import { describe, expect, it, vi } from 'vitest'

import { InMemoryCacheManager } from './cache-manager'

describe('InMemoryCacheManager', () => {
  it('serves fresh-cache hits only while fresh and clears by predicate', async () => {
    let now = 1_000
    const cache = new InMemoryCacheManager({ now: () => now })
    let calls = 0
    const load = vi.fn(async () => ({ count: ++calls }))
    const opts = { policy: 'fresh-cache' as const, freshTtlMs: 1_000 }

    await expect(cache.run('catalog:1', load, opts)).resolves.toEqual({ count: 1 })
    now += 1_000
    await expect(cache.run('catalog:1', load, opts)).resolves.toEqual({ count: 1 })
    expect(load).toHaveBeenCalledTimes(1)

    now += 1
    await expect(cache.run('catalog:1', load, opts)).resolves.toEqual({ count: 2 })
    expect(load).toHaveBeenCalledTimes(2)

    cache.clear((key) => key.startsWith('catalog:'))
    await expect(cache.run('catalog:1', load, opts)).resolves.toEqual({ count: 3 })
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('reads an entry only while it is younger than the given max age', () => {
    let now = 0
    const cache = new InMemoryCacheManager({ now: () => now })
    cache.set('k', 'value')

    now = 500
    expect(cache.get('k', { maxAgeMs: 500 })).toBe('value')
    now = 501
    expect(cache.get('k', { maxAgeMs: 500 })).toBeUndefined()
    expect(cache.get('k')).toBe('value')
  })

  it('serves stale-while-revalidate and refreshes in background after freshTtlMs', async () => {
    let now = 1_000
    const cache = new InMemoryCacheManager({ now: () => now })
    let version = 0
    const load = vi.fn(async () => ({ version: ++version }))
    const opts = {
      policy: 'stale-while-revalidate' as const,
      freshTtlMs: 1_000,
      staleTtlMs: 10_000,
    }

    await expect(cache.run('catalog:swr', load, opts)).resolves.toEqual({ version: 1 })

    now += 2_000
    await expect(cache.run('catalog:swr', load, opts)).resolves.toEqual({ version: 1 })
    await Promise.resolve()
    await Promise.resolve()
    expect(load).toHaveBeenCalledTimes(2)

    await expect(cache.run('catalog:swr', load, opts)).resolves.toEqual({ version: 2 })

    now += 20_000
    await expect(cache.run('catalog:swr', load, opts)).resolves.toEqual({ version: 3 })
    expect(load).toHaveBeenCalledTimes(3)
  })

  it('deduplicates concurrent loads when dedupe is enabled and supports clearInFlight', async () => {
    const cache = new InMemoryCacheManager()
    const resolvers: Array<(value: { ok: boolean }) => void> = []
    const load = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolvers.push(resolve)
        }),
    )

    const p1 = cache.run('items:1', load, { dedupe: true })
    const p2 = cache.run('items:1', load, { dedupe: true })
    expect(load).toHaveBeenCalledTimes(1)

    resolvers[0]({ ok: true })
    await expect(Promise.all([p1, p2])).resolves.toEqual([{ ok: true }, { ok: true }])

    const pending = cache.run('items:2', load, { dedupe: true })
    cache.clearInFlight((key) => key === 'items:2')
    const next = cache.run('items:2', load, { dedupe: true })
    expect(load).toHaveBeenCalledTimes(3)

    resolvers[1]({ ok: true })
    resolvers[2]({ ok: true })
    await expect(Promise.all([pending, next])).resolves.toEqual([{ ok: true }, { ok: true }])
  })

  it('revalidates in the background through a load marked as background, once per key', async () => {
    let now = 0
    const cache = new InMemoryCacheManager({ now: () => now })
    const contexts: unknown[] = []
    const load = vi.fn(async (context?: unknown) => {
      contexts.push(context)
      return { version: contexts.length }
    })
    const opts = { policy: 'stale-while-revalidate' as const, freshTtlMs: 10, staleTtlMs: 1_000 }

    await cache.run('k', load, opts)
    now = 100
    await cache.run('k', load, opts)
    await cache.run('k', load, opts)
    await vi.waitFor(() => expect(cache.get('k')).toEqual({ version: 2 }))

    expect(load).toHaveBeenCalledTimes(2)
    expect(contexts).toEqual([{ background: false }, { background: true }])
  })

  it('drops a load result when the key is cleared while the load is in flight', async () => {
    const cache = new InMemoryCacheManager()
    let release!: (value: string) => void
    const pending = cache.run('cat:1', () => new Promise<string>((resolve) => (release = resolve)), {
      policy: 'fresh-cache',
    })

    cache.clear((key) => key.startsWith('cat:'))
    release('before-write')

    await expect(pending).resolves.toBe('before-write')
    expect(cache.get('cat:1')).toBeUndefined()
  })

  it('drops a load result when the key is written while the load is in flight', async () => {
    const cache = new InMemoryCacheManager()
    let release!: (value: string) => void
    const pending = cache.run('k', () => new Promise<string>((resolve) => (release = resolve)), { policy: 'fresh-cache' })

    cache.set('k', 'written')
    release('before-write')
    await pending

    expect(cache.get('k')).toBe('written')
  })

  it('never lets an older load overwrite a newer one for the same key', async () => {
    const cache = new InMemoryCacheManager()
    const releases: Array<(value: string) => void> = []
    const load = () => new Promise<string>((resolve) => releases.push(resolve))

    const older = cache.run('k', load, { policy: 'fresh-cache' })
    const newer = cache.run('k', load, { policy: 'fresh-cache' })
    releases[1]('newer')
    await newer
    releases[0]('older')
    await older

    expect(cache.get('k')).toBe('newer')
  })

  it('keeps notifying the other listeners when one throws and reports the error', () => {
    const onListenerError = vi.fn()
    const cache = new InMemoryCacheManager({ now: () => 0 }, onListenerError)
    const failure = new Error('listener bug')
    const healthy = vi.fn()
    cache.subscribe('k', () => {
      throw failure
    })
    cache.subscribe('k', healthy)

    expect(() => cache.set('k', 1)).not.toThrow()
    expect(healthy).toHaveBeenCalledTimes(1)
    expect(onListenerError).toHaveBeenCalledWith(failure)
  })

  it('supports reactive set, update, updateByPrefix, subscribe and unsubscribe', () => {
    const cache = new InMemoryCacheManager()
    const declListener = vi.fn()
    const itemsListener = vi.fn()

    const unsubDecl = cache.subscribe('decl:ship-1', declListener)
    const unsubItems = cache.subscribe('items:ship-1:', itemsListener, { prefix: true })

    cache.set('decl:ship-1', { revision: '1' })
    expect(cache.get('decl:ship-1')).toEqual({ revision: '1' })
    expect(declListener).toHaveBeenCalledTimes(1)

    cache.update<{ revision: string }>('decl:ship-1', (curr) => ({ revision: String(Number(curr.revision) + 1) }))
    expect(cache.get('decl:ship-1')).toEqual({ revision: '2' })
    expect(declListener).toHaveBeenCalledTimes(2)

    cache.set('items:ship-1:p1', [{ id: '1', name: 'Old' }])
    cache.set('items:ship-1:p2', [{ id: '2', name: 'Other' }])
    expect(itemsListener).toHaveBeenCalledTimes(2)

    cache.updateByPrefix<Array<{ id: string; name: string }>>('items:ship-1:', (rows) =>
      rows.map((row) => (row.id === '1' ? { ...row, name: 'New' } : row)),
    )
    expect(cache.get('items:ship-1:p1')).toEqual([{ id: '1', name: 'New' }])
    expect(itemsListener).toHaveBeenCalledTimes(3)

    unsubDecl()
    unsubItems()
    cache.clear()
    expect(declListener).toHaveBeenCalledTimes(2)
    expect(itemsListener).toHaveBeenCalledTimes(3)
  })
})
