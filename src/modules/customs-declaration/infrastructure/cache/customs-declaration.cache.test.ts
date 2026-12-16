import { describe, expect, it } from 'vitest'

import { ReadCache } from '@/lib/infrastructure/read-cache'
import type { CustomsDeclarationEvent, GoodsCatalogPage, GoodsItemPage } from '../../application'
import { CustomsDeclaration, GoodsItem } from '../../domain'
import { CustomsDeclarationCache } from './customs-declaration.cache'

const declaration = (revision: string, shipmentId = 'a') =>
  new CustomsDeclaration({ id: `decl-${shipmentId}`, shipmentId, revision })
const goodsItem = (id: string, description: string) =>
  new GoodsItem({ id, position: 1, itemCode: null, hsCode: null, description })
const page = (items: GoodsItem[], nextCursor: string | null = null): GoodsItemPage => ({ items, nextCursor })
const emptyCatalog = (): GoodsCatalogPage => ({ items: [], nextCursor: null })

function setup() {
  let now = 0
  const clock = { now: () => now }
  const store = new ReadCache(clock)
  const cache = new CustomsDeclarationCache(clock, store)
  const events: CustomsDeclarationEvent[] = []
  cache.subscribe('a', (event) => events.push(event))
  return { cache, store, events, advance: (ms: number) => (now += ms) }
}

describe('CustomsDeclarationCache', () => {
  it('serves the declaration and goods pages for 60 seconds and catalogue pages for 30', async () => {
    const { cache, advance } = setup()
    let reads = 0
    const readAll = async () => {
      await cache.readDeclaration('a', async () => (reads++, declaration('1')))
      await cache.readGoodsItems('a', { limit: 50 }, async () => (reads++, page([])))
      await cache.readCatalog('a', { limit: 50 }, async () => (reads++, emptyCatalog()))
    }

    await readAll()
    advance(30_000)
    await readAll()
    expect(reads).toBe(3)
    advance(1)
    await readAll()
    expect(reads).toBe(4)
    advance(30_000) // 60s since the first read; the catalogue was read again 30s ago
    await readAll()
    expect(reads).toBe(6)
  })

  it('does not serve a still-fresh goods page from before an independently refreshed revision', async () => {
    const { cache, advance } = setup()
    await cache.readDeclaration('a', async () => declaration('1'))
    advance(10)
    await cache.readGoodsItems('a', undefined, async () => page([goodsItem('g1', 'old field')]))
    advance(60_000)
    await cache.readDeclaration('a', async () => declaration('2'))
    const current = await cache.readGoodsItems('a', undefined, async () => page([goodsItem('g1', 'other editor')]))
    expect(current.items[0].description).toBe('other editor')
  })

  it('writes the acknowledged revision and drops the cached cursor chain', async () => {
    const { cache, store, events } = setup()
    await cache.readDeclaration('a', async () => declaration('1'))
    await cache.readGoodsItems('a', { limit: 50 }, async () => page([goodsItem('g-1', 'old')], 'two'))
    await cache.readGoodsItems('a', { cursor: 'two', limit: 50 }, async () => page([goodsItem('g-2', 'kept')]))

    cache.applyGoodsItemsUpdate('a', '1', '2')

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('2')
    expect(store.get(cache.goodsItemsKey('a', { limit: 50 }))).toBeUndefined()
    expect(store.get(cache.goodsItemsKey('a', { cursor: 'two', limit: 50 }))).toBeUndefined()
    expect(events).toEqual(['DECLARATION_UPDATED', 'GOODS_ITEMS_UPDATED', 'CATALOG_INVALIDATED'])
  })

  it('writes the saved revision even when the cached declaration has expired', async () => {
    const { cache, store, advance } = setup()
    await cache.readDeclaration('a', async () => declaration('1'))
    advance(60_001)

    cache.applyGoodsItemsUpdate('a', '1', '2')

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a'))).toEqual(declaration('2'))
  })

  it('drops the catalogue after an update, since its markers may have moved', async () => {
    const { cache, store } = setup()
    await cache.readCatalog('a', { q: 'áo', limit: 50 }, async () => emptyCatalog())

    cache.applyGoodsItemsUpdate('a', '1', '2')

    expect(store.get(cache.catalogKey('a', { q: 'áo', limit: 50 }))).toBeUndefined()
  })

  it('caches the declaration an import returned and drops the goods list and catalogue', async () => {
    const { cache, store, events } = setup()
    await cache.readGoodsItems('a', { limit: 50 }, async () => page([goodsItem('g-1', 'old')]))
    await cache.readCatalog('a', { limit: 50 }, async () => emptyCatalog())

    cache.applyCatalogImport('a', declaration('3'), { added: 1, expectedRevision: '2' })

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('3')
    expect(store.get(cache.goodsItemsKey('a', { limit: 50 }))).toBeUndefined()
    expect(store.get(cache.catalogKey('a', { limit: 50 }))).toBeUndefined()
    expect(events).toEqual(['DECLARATION_UPDATED', 'GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED'])
  })

  it('does not let a read that started before a write replace what the write cached', async () => {
    const { cache, store } = setup()
    let releaseGoods!: (value: GoodsItemPage) => void
    const staleGoods = cache.readGoodsItems('a', { limit: 50 }, () => new Promise((resolve) => (releaseGoods = resolve)))

    cache.applyCatalogImport('a', declaration('2'), { added: 1, expectedRevision: '1' })
    releaseGoods(page([goodsItem('g-1', 'stale')]))
    await staleGoods

    expect(store.get(cache.goodsItemsKey('a', { limit: 50 }))).toBeUndefined()
  })

  it('leaves the cache alone and tells nobody when an import added nothing and kept the revision', async () => {
    const { cache, store, events } = setup()
    await cache.readDeclaration('a', async () => declaration('4'))
    await cache.readGoodsItems('a', { limit: 50 }, async () => page([goodsItem('g-1', 'kept')]))
    await cache.readCatalog('a', { limit: 50 }, async () => emptyCatalog())

    // A late answer: the cache already holds a newer revision than the one this import was sent with.
    cache.applyCatalogImport('a', declaration('3'), { added: 0, expectedRevision: '3' })

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('4')
    expect(store.get(cache.goodsItemsKey('a', { limit: 50 }))).toBeDefined()
    expect(store.get(cache.catalogKey('a', { limit: 50 }))).toBeDefined()
    expect(events).toEqual([])
  })

  it('does not stop a running read when an import added nothing', async () => {
    const { cache, store } = setup()
    let release!: (value: GoodsItemPage) => void
    const running = cache.readGoodsItems('a', { limit: 50 }, () => new Promise((resolve) => (release = resolve)))

    cache.applyCatalogImport('a', declaration('1'), { added: 0, expectedRevision: '1' })
    release(page([goodsItem('g-1', 'fresh')]))
    await running

    expect(store.get(cache.goodsItemsKey('a', { limit: 50 }))).toBeDefined()
  })

  it('preserves the observed declaration and page when an older successful import replies', async () => {
    const { cache, store, events } = setup()
    await cache.readDeclaration('a', async () => declaration('3'))
    const newerPage = await cache.readGoodsItems('a', undefined, async () => page([goodsItem('g-1', 'newer')], 'r3'))

    cache.applyCatalogImport('a', declaration('2'), { added: 1, expectedRevision: '1' })

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('3')
    expect(store.get(cache.goodsItemsKey('a'))).toBe(newerPage)
    expect(events).toEqual([])
  })

  it('still invalidates when an import added nothing but the revision moved', async () => {
    const { cache, store, events } = setup()
    await cache.readGoodsItems('a', { limit: 50 }, async () => page([goodsItem('g-1', 'old')]))

    cache.applyCatalogImport('a', declaration('3'), { added: 0, expectedRevision: '2' })

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a'))?.revision).toBe('3')
    expect(store.get(cache.goodsItemsKey('a', { limit: 50 }))).toBeUndefined()
    expect(events).toEqual(['DECLARATION_UPDATED', 'GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED'])
  })

  it('keeps another shipment untouched when an import adds rows', async () => {
    const { cache, store } = setup()
    await cache.readGoodsItems('b', { limit: 50 }, async () => page([goodsItem('g-1', 'b-row')]))
    const eventsOfB: CustomsDeclarationEvent[] = []
    cache.subscribe('b', (event) => eventsOfB.push(event))

    cache.applyCatalogImport('a', declaration('2'), { added: 1, expectedRevision: '1' })

    expect(store.get(cache.goodsItemsKey('b', { limit: 50 }))).toBeDefined()
    expect(eventsOfB).toEqual([])
  })

  it('drops everything cached for one shipment and nothing for another', async () => {
    const { cache, store, events } = setup()
    await cache.readDeclaration('a', async () => declaration('1'))
    await cache.readDeclaration('b', async () => declaration('1', 'b'))
    const eventsOfB: CustomsDeclarationEvent[] = []
    cache.subscribe('b', (event) => eventsOfB.push(event))

    cache.invalidateShipment('a')

    expect(store.get(cache.declarationKey('a'))).toBeUndefined()
    expect(store.get<CustomsDeclaration>(cache.declarationKey('b'))?.revision).toBe('1')
    expect(events).toEqual(['DECLARATION_UPDATED', 'GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED'])
    expect(eventsOfB).toEqual([])
  })

  it('keeps the shipments apart even when one id is a prefix of another', async () => {
    const { cache, store } = setup()
    await cache.readDeclaration('a:1', async () => declaration('1', 'a:1'))

    cache.invalidateShipment('a')

    expect(store.get<CustomsDeclaration>(cache.declarationKey('a:1'))?.revision).toBe('1')
  })

  it('stops telling a listener once it unsubscribes', () => {
    const { cache } = setup()
    const heard: CustomsDeclarationEvent[] = []
    const unsubscribe = cache.subscribe('a', (event) => heard.push(event))

    unsubscribe()
    cache.invalidateShipment('a')

    expect(heard).toEqual([])
  })
})
