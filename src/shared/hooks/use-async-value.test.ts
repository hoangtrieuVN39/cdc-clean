// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useAsyncValue } from './use-async-value'

type Load = (signal: AbortSignal) => Promise<string>

function render(load: Load, key = 'k') {
  return renderHook(({ k, l }) => useAsyncValue(k, l), { initialProps: { k: key, l: load } })
}

describe('useAsyncValue', () => {
  it('loads the value and keeps it while reloading', async () => {
    let version = 1
    let release: (() => void) | undefined
    const { result } = render(async () => {
      if (version > 1) await new Promise<void>((resolve) => (release = resolve))
      return `v${version}`
    })
    expect(result.current.loading).toBe(true)
    await waitFor(() => expect(result.current.value).toBe('v1'))

    version = 2
    act(() => result.current.reload())
    expect(result.current.value).toBe('v1')
    expect(result.current.loading).toBe(false)
    await waitFor(() => expect(release).toBeDefined())
    await act(async () => release?.())
    expect(result.current.value).toBe('v2')
  })

  it('reports a failed load only while there is no value, and recovers on reload', async () => {
    let fail = true
    const { result } = render(async () => (fail ? Promise.reject(new Error('down')) : 'ok'))
    await waitFor(() => expect(result.current.error).toBeInstanceOf(Error))
    expect(result.current.loading).toBe(false)

    fail = false
    act(() => result.current.reload())
    expect(result.current.error).toBeNull()
    await waitFor(() => expect(result.current.value).toBe('ok'))
  })

  it('keeps the value when a reload fails', async () => {
    let fail = false
    const { result } = render(async () => (fail ? Promise.reject(new Error('down')) : 'ok'))
    await waitFor(() => expect(result.current.value).toBe('ok'))

    fail = true
    await act(async () => result.current.reload())

    expect(result.current.value).toBe('ok')
    expect(result.current.error).toBeNull()
  })

  it('ignores a late result for an old key and cancels its load', async () => {
    const signals: AbortSignal[] = []
    let releaseOld: ((value: string) => void) | undefined
    const { result, rerender } = render((signal) => {
      signals.push(signal)
      return new Promise((resolve) => (releaseOld = resolve))
    }, 'a')
    await waitFor(() => expect(signals).toHaveLength(1))

    rerender({ k: 'b', l: async () => 'from-b' })
    expect(result.current.value).toBeUndefined()
    await waitFor(() => expect(result.current.value).toBe('from-b'))
    await act(async () => releaseOld?.('from-a'))

    expect(result.current.value).toBe('from-b')
    expect(signals[0].aborted).toBe(true)
  })
})
