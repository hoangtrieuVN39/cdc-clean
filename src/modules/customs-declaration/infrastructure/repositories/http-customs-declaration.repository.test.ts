import { describe, expect, it, vi } from 'vitest'

import { InMemoryCacheManager } from '@/lib/infrastructure/cache-manager'
import { createPlatformApiClient } from '@/lib/infrastructure/platform-api'
import { CustomsDeclarationRevisionConflictError } from '../../domain'
import { HttpCustomsDeclarationRepository } from './http-customs-declaration.repository'

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

const declarationPayload = (revision = '1') => ({
  id: 'decl-1',
  shipmentId: 'ship-1',
  revision,
})

const goodsItemsPayload = (description = 'Áo thun') => ({
  items: [{ id: 'g-1', position: 1, data: { itemCode: 'AT-001', hsCode: '61091000', description } }],
  nextCursor: null,
})

const catalogPayload = (name: string) => ({
  items: [
    {
      id: 'cat-1',
      name,
      itemCode: 'AT-001',
      hsCode: '61091000',
      originCountryCode: 'VN',
      unit1Code: 'PCE',
      unit2Code: null,
      importTariffCode: null,
      vatTariffCode: null,
      inDeclaration: false,
    },
  ],
  nextCursor: null,
})

describe('HttpCustomsDeclarationRepository', () => {
  it('supports cache-first and network-only policies for getDeclaration', async () => {
    const cacheManager = new InMemoryCacheManager()
    let version = 0
    const fetchImpl = vi.fn(async (input: string) => {
      if (input.endsWith('/goods-catalog')) return jsonResponse(200, catalogPayload(`Item v${++version}`))
      return jsonResponse(200, declarationPayload(String(++version)))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)

    const d1 = await repo.getDeclaration('ship-1')
    const d2 = await repo.getDeclaration('ship-1', { policy: 'cache-first' })
    expect(d1.revision).toBe('1')
    expect(d2.revision).toBe('1')
    expect(repo.getCachedDeclaration('ship-1')?.revision).toBe('1')
    expect(fetchImpl).toHaveBeenCalledTimes(1)

    const d3 = await repo.getDeclaration('ship-1', { policy: 'network-only' })
    expect(d3.revision).toBe('2')
    expect(repo.getCachedDeclaration('ship-1')?.revision).toBe('2')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('writes-through updateGoodsItems to declaration and goods-items caches and notifies subscribers', async () => {
    const cacheManager = new InMemoryCacheManager()
    const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return jsonResponse(200, { revision: '2' })
      if (input.includes('/goods')) return jsonResponse(200, goodsItemsPayload('Áo cũ'))
      return jsonResponse(200, declarationPayload('1'))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)

    const declListener = vi.fn()
    const itemsListener = vi.fn()
    repo.subscribeDeclaration('ship-1', declListener)
    repo.subscribeGoodsItems('ship-1', itemsListener)

    await repo.getDeclaration('ship-1')
    await repo.listGoodsItems('ship-1')
    expect(declListener).toHaveBeenCalledTimes(1)
    expect(itemsListener).toHaveBeenCalledTimes(1)

    await repo.updateGoodsItems('ship-1', {
      expectedRevision: '1',
      items: [{ id: 'g-1', itemCode: 'AT-002', hsCode: '61091000', description: 'Áo mới' }],
    })

    expect(repo.getCachedDeclaration('ship-1')?.revision).toBe('2')
    expect(declListener).toHaveBeenCalledTimes(2)
    expect(itemsListener).toHaveBeenCalledTimes(2)

    const cachedPage = await repo.listGoodsItems('ship-1', undefined, { policy: 'cache-first' })
    expect(cachedPage.items[0].description).toBe('Áo mới')
    expect(fetchImpl).toHaveBeenCalledTimes(3) // GET decl + GET goods + PUT goods (no extra GET!)
  })

  it('writes-through declaration and invalidates list caches on importGoodsFromCatalog and 409 conflict', async () => {
    const cacheManager = new InMemoryCacheManager()
    let catalogVersion = 1
    let failConflict = false
    const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && failConflict) {
        return jsonResponse(409, { code: 'REVISION_CONFLICT', message: 'Stale revision' })
      }
      if (init?.method === 'POST') {
        return jsonResponse(200, {
          ...declarationPayload('5'),
          catalogImport: { requested: 1, added: 1, skippedDuplicates: [], notFound: [], droppedFields: [] },
        })
      }
      if (input.endsWith('/goods-catalog')) {
        return jsonResponse(200, catalogPayload(`Item v${catalogVersion++}`))
      }
      return jsonResponse(200, declarationPayload('1'))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)

    await repo.getDeclaration('ship-1')
    const first = await repo.listGoodsCatalog('ship-1')
    expect(first.items[0].name).toBe('Item v1')

    await repo.importGoodsFromCatalog('ship-1', { expectedRevision: '1', catalogItemIds: ['cat-1'] })
    expect(repo.getCachedDeclaration('ship-1')?.revision).toBe('5')

    const afterImport = await repo.listGoodsCatalog('ship-1')
    expect(afterImport.items[0].name).toBe('Item v2')

    failConflict = true
    await expect(
      repo.updateGoodsItems('ship-1', { expectedRevision: '5', items: [] }),
    ).rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)
    expect(repo.getCachedDeclaration('ship-1')).toBeNull()
  })

  it('does not let a read that started before a write overwrite what the write cached', async () => {
    const cacheManager = new InMemoryCacheManager()
    let releaseRead: ((response: Response) => void) | undefined
    const fetchImpl = vi.fn(async (input: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return jsonResponse(200, { revision: '2' })
      if (input.includes('/goods')) return jsonResponse(200, goodsItemsPayload('Áo cũ'))
      return new Promise<Response>((resolve) => (releaseRead = resolve))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)
    const firstDescription = async () => (await repo.listGoodsItems('ship-1')).items[0].description

    const slowRead = repo.getDeclaration('ship-1', { policy: 'network-only' })
    await vi.waitFor(() => expect(releaseRead).toBeDefined())
    expect(await firstDescription()).toBe('Áo cũ')
    await repo.updateGoodsItems('ship-1', {
      expectedRevision: '1',
      items: [{ id: 'g-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo mới' }],
    })
    releaseRead?.(jsonResponse(200, declarationPayload('1')))

    await expect(slowRead).resolves.toBeDefined()
    expect(repo.getCachedDeclaration('ship-1')?.revision).not.toBe('1')
    expect(await firstDescription()).toBe('Áo mới')
  })

  it('refetches a cache-first read once the cached copy is older than a minute', async () => {
    let now = 0
    const cacheManager = new InMemoryCacheManager({ now: () => now })
    let version = 0
    const fetchImpl = vi.fn(async () => jsonResponse(200, declarationPayload(String(++version))))
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)

    await repo.getDeclaration('ship-1')
    now = 60_000
    expect((await repo.getDeclaration('ship-1')).revision).toBe('1')
    now = 60_001
    expect(repo.getCachedDeclaration('ship-1')?.revision).toBe('1')
    expect((await repo.getDeclaration('ship-1')).revision).toBe('2')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('serves a stale catalogue page and finishes revalidating it even after the caller aborts', async () => {
    let now = 0
    const cacheManager = new InMemoryCacheManager({ now: () => now })
    let version = 0
    const fetchImpl = vi.fn(async (_input: string, init?: RequestInit) => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError')
      return jsonResponse(200, catalogPayload(`Item v${++version}`))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)

    await repo.listGoodsCatalog('ship-1', undefined, new AbortController().signal)
    now = 31_000
    const caller = new AbortController()
    const stale = await repo.listGoodsCatalog('ship-1', undefined, caller.signal)
    caller.abort()

    expect(stale.items[0].name).toBe('Item v1')
    await vi.waitFor(async () => expect((await repo.listGoodsCatalog('ship-1')).items[0].name).toBe('Item v2'))
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['Platform fails', () => jsonResponse(503, { code: 'UNAVAILABLE' })],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('drops the cached shipment when a write may have been applied but %s', async (_case, failWrite) => {
    const cacheManager = new InMemoryCacheManager()
    const fetchImpl = vi.fn(async (_input: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return failWrite()
      return jsonResponse(200, declarationPayload('1'))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)
    await repo.getDeclaration('ship-1')

    await expect(repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })).rejects.toThrow()
    expect(repo.getCachedDeclaration('ship-1')).toBeNull()
  })

  it('keeps the cached shipment when Platform rejects the write outright', async () => {
    const cacheManager = new InMemoryCacheManager()
    const fetchImpl = vi.fn(async (_input: string, init?: RequestInit) => {
      if (init?.method === 'PUT') return jsonResponse(422, { code: 'INVALID', message: 'HS code is invalid' })
      return jsonResponse(200, declarationPayload('1'))
    })
    const client = createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl })
    const repo = new HttpCustomsDeclarationRepository(client, cacheManager)
    await repo.getDeclaration('ship-1')

    await expect(repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })).rejects.toThrow('HS code is invalid')
    expect(repo.getCachedDeclaration('ship-1')?.revision).toBe('1')
  })
})
