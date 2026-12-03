import { QueryObserver } from '@tanstack/query-core'
import { describe, expect, it, vi } from 'vitest'

import { createQueryClient, mapInfinitePages, updateAfterWrite } from './query-client'

describe('updateAfterWrite', () => {
  it('does not let a read that started before the write replace what the write cached', async () => {
    const client = createQueryClient()
    let releaseFirstRead: ((value: number) => void) | undefined
    let reads = 0
    const observer = new QueryObserver(client, {
      queryKey: ['scope', 'value'],
      queryFn: () => {
        reads += 1
        return reads === 1 ? new Promise<number>((resolve) => (releaseFirstRead = resolve)) : Promise.resolve(2)
      },
    })
    const unsubscribe = observer.subscribe(() => undefined)
    await vi.waitFor(() => expect(releaseFirstRead).toBeDefined())

    await updateAfterWrite(client, ['scope'], () => client.setQueryData(['scope', 'value'], 2))
    releaseFirstRead?.(1)

    await vi.waitFor(() => expect(reads).toBe(2))
    await vi.waitFor(() => expect(client.getQueryData(['scope', 'value'])).toBe(2))
    unsubscribe()
  })

  it('leaves reads outside the scope alone', async () => {
    const client = createQueryClient()
    let release: ((value: string) => void) | undefined
    const other = client.fetchQuery({ queryKey: ['other'], queryFn: () => new Promise<string>((resolve) => (release = resolve)) })
    await vi.waitFor(() => expect(release).toBeDefined())

    await updateAfterWrite(client, ['scope'], () => undefined)
    release?.('kept')

    await expect(other).resolves.toBe('kept')
  })
})

describe('mapInfinitePages', () => {
  it('maps every loaded page and keeps the page params', () => {
    const data = { pages: [[1], [2, 3]], pageParams: [undefined, 'two'] }
    expect(mapInfinitePages(data, (page) => page.map((n) => n * 10))).toEqual({
      pages: [[10], [20, 30]],
      pageParams: [undefined, 'two'],
    })
  })

  it('leaves an unloaded query unloaded', () => {
    expect(mapInfinitePages<number[], string>(undefined, (page) => page)).toBeUndefined()
  })
})
