// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { useCursorPages, type CursorPage } from './use-cursor-pages'

type Load = (cursor: string | undefined, signal: AbortSignal) => Promise<CursorPage<string>>

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const page = (items: string[], nextCursor: string | null = null): CursorPage<string> => ({ items, nextCursor })

function render(load: Load, key = 'k') {
  return renderHook(({ k, l }) => useCursorPages(k, l), { initialProps: { k: key, l: load } })
}

describe('useCursorPages', () => {
  it('loads the first page, then the next one on demand', async () => {
    const load = vi.fn<Load>(async (cursor) => (cursor ? page(['b']) : page(['a'], 'two')))
    const { result } = render(load)

    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.items).toEqual(['a']))
    expect(result.current.loading).toBe(false)
    expect(result.current.hasMore).toBe(true)

    act(() => result.current.loadMore())
    expect(result.current.loadingMore).toBe(true)
    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']))
    expect(result.current.hasMore).toBe(false)
    expect(load.mock.calls.map(([cursor]) => cursor)).toEqual([undefined, 'two'])
  })

  it('reports a failed first load as the error, and loads again on reset', async () => {
    let fail = true
    const { result } = render(async () => (fail ? Promise.reject(new Error('down')) : page(['a'])))

    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error))
    expect(result.current.loading).toBe(false)

    fail = false
    act(() => result.current.reset())
    expect(result.current.error).toBeNull()
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.items).toEqual(['a']))
  })

  it('keeps loaded rows when loading more fails, stops offering more, and retries the same cursor', async () => {
    let failMore = true
    const load = vi.fn<Load>(async (cursor) => {
      if (!cursor) return page(['a'], 'two')
      if (failMore) throw new Error('page 2 failed')
      return page(['b'])
    })
    const { result } = render(load)
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.loadMoreError).toBeInstanceOf(Error))
    expect(result.current.items).toEqual(['a'])
    expect(result.current.error).toBeNull()
    expect(result.current.hasMore).toBe(false)

    failMore = false
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items).toEqual(['a', 'b']))
    expect(result.current.loadMoreError).toBeNull()
    expect(load.mock.calls.map(([cursor]) => cursor)).toEqual([undefined, 'two', 'two'])
  })

  it('reads every loaded page again on reread and swaps them in at once', async () => {
    let version = 1
    const load = vi.fn<Load>(async (cursor) => (cursor ? page([`b${version}`]) : page([`a${version}`], 'two')))
    const { result } = render(load)
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items).toEqual(['a1', 'b1']))

    version = 2
    act(() => result.current.reread())
    expect(result.current.items).toEqual(['a1', 'b1'])
    await waitFor(() => expect(result.current.items).toEqual(['a2', 'b2']))
    expect(load.mock.calls.slice(2).map(([cursor]) => cursor)).toEqual([undefined, 'two'])
  })

  it('keeps showing the old rows while reset loads the first page again', async () => {
    const second = deferred<CursorPage<string>>()
    let calls = 0
    const { result } = render(async () => (++calls === 1 ? page(['old'], 'two') : second.promise))
    await waitFor(() => expect(result.current.items).toEqual(['old']))

    act(() => result.current.reset())
    expect(result.current.items).toEqual(['old'])
    expect(result.current.loading).toBe(false)

    await act(async () => second.resolve(page(['new'])))
    expect(result.current.items).toEqual(['new'])
    expect(result.current.hasMore).toBe(false)
  })

  it('reloads as many pages as were loaded on reset, so rows past the first page stay', async () => {
    let version = 'old'
    const load = vi.fn<Load>(async (cursor) => (cursor ? page([`${version}-b`]) : page([`${version}-a`], 'two')))
    const { result } = render(load)
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items).toEqual(['old-a', 'old-b']))

    version = 'new'
    act(() => result.current.reset())
    await waitFor(() => expect(result.current.items).toEqual(['new-a', 'new-b']))
  })

  it('lets a pending reset stand when a reread is asked for meanwhile', async () => {
    const reset = deferred<CursorPage<string>>()
    let calls = 0
    const load = vi.fn<Load>(async (cursor) => {
      calls += 1
      if (calls === 1) return page(['old'], 'two')
      if (calls === 2) return page(['old-2'])
      return reset.promise
    })
    const { result } = render(load)
    await waitFor(() => expect(result.current.hasMore).toBe(true))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items).toEqual(['old', 'old-2']))

    act(() => result.current.reset())
    act(() => result.current.reread())
    await act(async () => reset.resolve(page(['new'])))

    expect(result.current.items).toEqual(['new'])
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('ignores the result of a load that a newer one replaced', async () => {
    const first = deferred<CursorPage<string>>()
    let calls = 0
    const { result } = render(async () => (++calls === 1 ? first.promise : page(['newer'])))

    act(() => result.current.reset())
    await waitFor(() => expect(result.current.items).toEqual(['newer']))
    await act(async () => first.resolve(page(['older'])))

    expect(result.current.items).toEqual(['newer'])
  })

  it('starts the replacing load before cancelling the old one, so a shared request survives', async () => {
    const signals: AbortSignal[] = []
    let startedWhileOldAlive = false
    const { result } = render(async (_cursor, signal) => {
      startedWhileOldAlive ||= signals.length > 0 && !signals[0].aborted
      signals.push(signal)
      return new Promise<CursorPage<string>>(() => undefined)
    })
    await waitFor(() => expect(signals).toHaveLength(1))

    act(() => result.current.reset())

    expect(startedWhileOldAlive).toBe(true)
    expect(signals[0].aborted).toBe(true)
  })

  it('starts over for a new key and cancels the loads of the old one', async () => {
    const signals = new Map<string, AbortSignal>()
    const forKey = (key: string): Load => async (_cursor, signal) => {
      signals.set(key, signal)
      return key === 'a' ? new Promise(() => undefined) : page([`from-${key}`])
    }
    const { result, rerender } = render(forKey('a'), 'a')
    await waitFor(() => expect(signals.has('a')).toBe(true))

    rerender({ k: 'b', l: forKey('b') })
    expect(result.current.items).toEqual([])
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.items).toEqual(['from-b']))
    expect(signals.get('a')?.aborted).toBe(true)
  })

  it('cancels its loads when it unmounts', async () => {
    let signal: AbortSignal | undefined
    const { unmount } = render(async (_cursor, s) => {
      signal = s
      return new Promise(() => undefined)
    })
    await waitFor(() => expect(signal).toBeDefined())

    unmount()

    expect(signal?.aborted).toBe(true)
  })
})
