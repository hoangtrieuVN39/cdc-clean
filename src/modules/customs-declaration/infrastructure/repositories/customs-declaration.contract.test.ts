import { describe, expect, it, vi } from 'vitest'

import { InMemoryCacheManager } from '@/lib/infrastructure/cache-manager'
import { createPlatformApiClient } from '@/lib/infrastructure/platform-api'
import type { CustomsDeclarationRepository, GoodsCatalogRepository, GoodsItemsChange } from '../../application'
import { CustomsDeclaration, CustomsDeclarationRevisionConflictError } from '../../domain'
import { CustomsDeclarationCacheStore } from '../cache/customs-declaration-cache.store'
import { HttpCustomsDeclarationRepository } from './http-customs-declaration.repository'
import { MockCustomsDeclarationRepository } from './mock-customs-declaration.repository'

type CustomsDeclarationAdapter = CustomsDeclarationRepository & GoodsCatalogRepository

const CATALOG_FIXTURE = [
  { id: 'cat-1', name: 'Áo thun cotton', itemCode: 'AT-001', hsCode: '61091000' },
  { id: 'cat-2', name: 'Quần jean nam', itemCode: 'QJ-002', hsCode: '62034200' },
  { id: 'cat-3', name: 'Giày thể thao', itemCode: 'GT-003', hsCode: '64041100' },
] as const

function createHttpFixture(cacheManager: InMemoryCacheManager): CustomsDeclarationAdapter {
  const shipments = new Map(
    ['a', 'b'].map((id) => [
      id,
      {
        id: `decl-${id}`,
        shipmentId: id,
        revision: 1,
        goods: [
          { id: 'goods-1', position: 1, data: { itemCode: 'AT-001' as string | null, hsCode: '61091000' as string | null, description: 'Áo thun cotton' as string | null } },
          { id: 'goods-2', position: 2, data: { itemCode: null as string | null, hsCode: '85171200' as string | null, description: 'Điện thoại di động' as string | null } },
        ],
      },
    ]),
  )
  const client = createPlatformApiClient({
    basePath: 'https://platform.test',
    fetchImpl: async (input, init) => {
      const { pathname, searchParams } = new URL(input)
      const shipment = shipments.get(pathname.split('/')[4])!

      if (init?.method === 'PUT' && pathname.endsWith('/goods')) {
        const body = JSON.parse(String(init.body)) as {
          expectedRevision: string
          items: Array<{ id: string; itemCode: string | null; hsCode: string | null; description: string | null }>
        }
        if (body.expectedRevision !== String(shipment.revision)) {
          return Response.json({ code: 'REVISION_CONFLICT', message: 'Stale revision' }, { status: 409 })
        }
        const updates = new Map(body.items.map((item) => [item.id, item]))
        for (const row of shipment.goods) {
          const update = updates.get(row.id)
          if (update) {
            row.data = { itemCode: update.itemCode, hsCode: update.hsCode, description: update.description }
          }
        }
        shipment.revision += 1
        return Response.json({ revision: String(shipment.revision) })
      }

      if (init?.method === 'POST' && pathname.endsWith('/goods/from-catalog')) {
        const body = JSON.parse(String(init.body)) as { expectedRevision: string; catalogItemIds: string[] }
        if (body.expectedRevision !== String(shipment.revision)) {
          return Response.json({ code: 'REVISION_CONFLICT', message: 'Stale revision' }, { status: 409 })
        }
        const notFound: string[] = []
        const skippedDuplicates: Array<{ catalogItemId: string; name: string; matchedGoodsItemIds: string[] }> = []
        let added = 0
        for (const id of body.catalogItemIds) {
          const seed = CATALOG_FIXTURE.find((item) => item.id === id)
          if (!seed) {
            notFound.push(id)
            continue
          }
          const matched = shipment.goods.filter((row) => row.data.itemCode === seed.itemCode)
          if (matched.length > 0) {
            skippedDuplicates.push({ catalogItemId: id, name: seed.name, matchedGoodsItemIds: matched.map((row) => row.id) })
            continue
          }
          shipment.goods.push({
            id: `goods-${seed.id}`,
            position: shipment.goods.length + 1,
            data: { itemCode: seed.itemCode, hsCode: seed.hsCode, description: seed.name },
          })
          added += 1
        }
        shipment.revision += 1
        return Response.json({
          id: shipment.id,
          shipmentId: shipment.shipmentId,
          revision: String(shipment.revision),
          catalogImport: { requested: body.catalogItemIds.length, added, skippedDuplicates, notFound, droppedFields: [] },
        })
      }

      if (pathname.endsWith('/goods-catalog')) {
        const needle = (searchParams.get('q') ?? '').trim().toLowerCase()
        const itemCodes = new Set(shipment.goods.map((row) => row.data.itemCode))
        const filtered = CATALOG_FIXTURE.filter(
          (seed) => !needle || seed.name.toLowerCase().includes(needle) || seed.itemCode.toLowerCase().includes(needle),
        ).map((seed) => ({
          ...seed,
          originCountryCode: 'VN',
          unit1Code: 'PCE',
          unit2Code: null,
          importTariffCode: null,
          vatTariffCode: null,
          inDeclaration: itemCodes.has(seed.itemCode),
        }))
        const start = Number(searchParams.get('cursor') ?? 0)
        const end = start + Number(searchParams.get('limit') ?? 50)
        return Response.json({ items: filtered.slice(start, end), nextCursor: end < filtered.length ? String(end) : null })
      }

      if (pathname.endsWith('/goods')) {
        const start = Number(searchParams.get('cursor') ?? 0)
        const end = start + Number(searchParams.get('limit') ?? 50)
        return Response.json({ items: shipment.goods.slice(start, end), nextCursor: end < shipment.goods.length ? String(end) : null })
      }

      return Response.json({ id: shipment.id, shipmentId: shipment.shipmentId, revision: String(shipment.revision) })
    },
  })
  return new HttpCustomsDeclarationRepository(client, cacheManager)
}

const adapters: { name: string; namespace: string; create: (cache: InMemoryCacheManager) => CustomsDeclarationAdapter }[] = [
  { name: 'HTTP', namespace: 'customs-declaration', create: createHttpFixture },
  { name: 'in-memory', namespace: 'customs-declaration.mock', create: (cache) => new MockCustomsDeclarationRepository(cache) },
]

describe.each(adapters)('$name customs declaration contract', ({ create, namespace }) => {
  it('continues after the returned cursor without repeating the first page', async () => {
    const repository = create(new InMemoryCacheManager())
    const first = await repository.listGoodsItems('a', { limit: 1 })
    expect(first.items.map((item) => item.id)).toEqual(['goods-1'])
    expect(first.nextCursor).not.toBeNull()
    const second = await repository.listGoodsItems('a', { cursor: first.nextCursor!, limit: 1 })
    expect(second.items.map((item) => item.id)).toEqual(['goods-2'])
    expect(second.nextCursor).toBeNull()
  })

  it('replaces a stale cached revision on a network-only read', async () => {
    const cache = new InMemoryCacheManager()
    const repository = create(cache)
    new CustomsDeclarationCacheStore(cache, namespace).setDeclaration('a', new CustomsDeclaration({ id: 'decl-a', shipmentId: 'a', revision: 'old' }))
    expect((await repository.getDeclaration('a')).revision).toBe('old')
    expect((await repository.getDeclaration('a', { policy: 'network-only' })).revision).toBe('1')
    expect((await repository.getDeclaration('a')).revision).toBe('1')
  })

  it('does not change the goods or revision of shipment B when saving A', async () => {
    const repository = create(new InMemoryCacheManager())
    await repository.updateGoodsItems('a', {
      expectedRevision: '1', items: [{ id: 'goods-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Edited in A' }],
    })
    expect((await repository.getDeclaration('a', { policy: 'network-only' })).revision).toBe('2')
    expect((await repository.getDeclaration('b', { policy: 'network-only' })).revision).toBe('1')
    expect((await repository.listGoodsItems('b', undefined, { policy: 'network-only' })).items[0].description).toBe('Áo thun cotton')
  })

  it('writes through updateGoodsItems to cached declaration and goods pages and notifies subscribers', async () => {
    const repository = create(new InMemoryCacheManager())
    const declarationListener = vi.fn()
    const goodsChanges: GoodsItemsChange[] = []
    repository.subscribeDeclaration('a', declarationListener)
    repository.subscribeGoodsItems('a', (change) => goodsChanges.push(change))

    await repository.getDeclaration('a')
    await repository.listGoodsItems('a', { limit: 50 })
    declarationListener.mockClear()
    goodsChanges.length = 0

    const response = await repository.updateGoodsItems('a', {
      expectedRevision: '1',
      items: [{ id: 'goods-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo mới' }],
    })

    expect(response.revision).toBe('2')
    expect(repository.getCachedDeclaration('a')?.revision).toBe('2')
    expect(repository.getCachedGoodsItems('a', { limit: 50 })?.items[0].description).toBe('Áo mới')
    expect(declarationListener).toHaveBeenCalledTimes(1)
    expect(goodsChanges).toEqual(['updated'])
  })

  it('rejects updateGoodsItems on revision conflict and invalidates shipment caches', async () => {
    const repository = create(new InMemoryCacheManager())
    const goodsChanges: GoodsItemsChange[] = []
    await repository.getDeclaration('a')
    await repository.listGoodsItems('a', { limit: 50 })
    repository.subscribeGoodsItems('a', (change) => goodsChanges.push(change))

    await expect(
      repository.updateGoodsItems('a', {
        expectedRevision: 'stale',
        items: [{ id: 'goods-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Nope' }],
      }),
    ).rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)

    expect(repository.getCachedDeclaration('a')).toBeNull()
    expect(repository.getCachedGoodsItems('a', { limit: 50 })).toBeNull()
    expect(goodsChanges).toEqual(['shipment-invalidated'])
  })

  it('lists goods catalog with search filter, cursor pagination, and inDeclaration markers', async () => {
    const repository = create(new InMemoryCacheManager())
    const page1 = await repository.listGoodsCatalog('a', { limit: 1 })
    expect(page1.items.map((item) => item.id)).toEqual(['cat-1'])
    expect(page1.items[0].inDeclaration).toBe(true)
    expect(page1.nextCursor).not.toBeNull()

    const page2 = await repository.listGoodsCatalog('a', { cursor: page1.nextCursor!, limit: 1 })
    expect(page2.items.map((item) => item.id)).toEqual(['cat-2'])
    expect(page2.items[0].inDeclaration).toBe(false)

    const filtered = await repository.listGoodsCatalog('a', { q: 'QJ-002' })
    expect(filtered.items.map((item) => item.id)).toEqual(['cat-2'])
  })

  it('imports catalog items, reports duplicates and missing IDs, updates declaration, and invalidates lists', async () => {
    const repository = create(new InMemoryCacheManager())
    const goodsChanges: GoodsItemsChange[] = []
    await repository.getDeclaration('a')
    await repository.listGoodsItems('a', { limit: 50 })
    const catalogBefore = await repository.listGoodsCatalog('a', { q: 'QJ-002' })
    expect(catalogBefore.items[0].inDeclaration).toBe(false)
    repository.subscribeGoodsItems('a', (change) => goodsChanges.push(change))

    const response = await repository.importGoodsFromCatalog('a', {
      expectedRevision: '1',
      catalogItemIds: ['cat-2', 'cat-1', 'cat-missing'],
    })

    expect(response.customsDeclaration.revision).toBe('2')
    expect(response.requested).toBe(3)
    expect(response.added).toBe(1)
    expect(response.skippedDuplicates).toEqual([
      { catalogItemId: 'cat-1', name: 'Áo thun cotton', matchedGoodsItemIds: ['goods-1'] },
    ])
    expect(response.notFound).toEqual(['cat-missing'])
    expect(repository.getCachedDeclaration('a')?.revision).toBe('2')
    expect(repository.getCachedGoodsItems('a', { limit: 50 })).toBeNull()
    expect(goodsChanges).toEqual(['goods-invalidated'])

    const reloadedGoods = await repository.listGoodsItems('a', { limit: 50 })
    expect(reloadedGoods.items.map((item) => item.itemCode)).toContain('QJ-002')

    const catalogAfter = await repository.listGoodsCatalog('a', { q: 'QJ-002' })
    expect(catalogAfter.items[0].inDeclaration).toBe(true)
  })

  it('rejects importGoodsFromCatalog on revision conflict and invalidates shipment caches', async () => {
    const repository = create(new InMemoryCacheManager())
    const goodsChanges: GoodsItemsChange[] = []
    await repository.getDeclaration('a')
    await repository.listGoodsItems('a', { limit: 50 })
    repository.subscribeGoodsItems('a', (change) => goodsChanges.push(change))

    await expect(
      repository.importGoodsFromCatalog('a', { expectedRevision: 'stale', catalogItemIds: ['cat-2'] }),
    ).rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)

    expect(repository.getCachedDeclaration('a')).toBeNull()
    expect(repository.getCachedGoodsItems('a', { limit: 50 })).toBeNull()
    expect(goodsChanges).toEqual(['shipment-invalidated'])
  })
})
