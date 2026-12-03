import { afterEach, describe, expect, it, vi } from 'vitest'

import { createPlatformApiClient } from '@/lib/infrastructure/platform-api'
import { createQueryClient } from '@/lib/infrastructure/query-client'
import { CustomsDeclaration } from '../../domain'
import { CustomsDeclarationCache } from '../cache/customs-declaration.cache'
import { CustomsDeclarationQueryOptions } from '../cache/customs-declaration.queries'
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

function setup(fetchImpl: (input: string, init?: RequestInit) => Promise<Response>) {
  const queryClient = createQueryClient()
  const cache = new CustomsDeclarationCache(queryClient)
  const fetch = vi.fn(fetchImpl)
  const repo = new HttpCustomsDeclarationRepository(createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl: fetch }), cache)
  return { queryClient, cache, repo, fetch, queries: new CustomsDeclarationQueryOptions(repo, cache) }
}

afterEach(() => vi.useRealTimers())

describe('HttpCustomsDeclarationRepository', () => {
  it('reads the declaration, goods and catalogue from their Platform endpoints', async () => {
    const { repo, fetch } = setup(async (input) => {
      if (input.includes('/goods-catalog')) return jsonResponse(200, catalogPayload('Áo'))
      if (input.includes('/goods')) return jsonResponse(200, goodsItemsPayload())
      return jsonResponse(200, declarationPayload('7'))
    })

    expect((await repo.getDeclaration('ship-1')).revision).toBe('7')
    expect((await repo.listGoodsItems('ship-1', { cursor: 'c1', limit: 20 })).items[0].description).toBe('Áo thun')
    expect((await repo.listGoodsCatalog('ship-1', { q: 'áo', limit: 10 })).items[0].name).toBe('Áo')

    expect(fetch.mock.calls.map(([input]) => input)).toEqual([
      'https://platform.test/api/v1/shipments/ship-1/customs-declaration',
      'https://platform.test/api/v1/shipments/ship-1/customs-declaration/goods?cursor=c1&limit=20',
      `https://platform.test/api/v1/shipments/ship-1/customs-declaration/goods-catalog?q=${encodeURIComponent('áo')}&limit=10`,
    ])
  })

  it.each([
    ['Platform fails', () => jsonResponse(503, { code: 'UNAVAILABLE' })],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('invalidates the cached shipment when a write may have been applied but %s', async (_case, failWrite) => {
    const { repo, cache, queryClient } = setup(async (_input, init) => (init?.method === 'PUT' ? failWrite() : jsonResponse(200, {})))
    queryClient.setQueryData(cache.declarationKey('ship-1'), new CustomsDeclaration({ id: 'decl-1', shipmentId: 'ship-1', revision: '1' }))

    await expect(repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })).rejects.toThrow()
    expect(queryClient.getQueryState(cache.declarationKey('ship-1'))?.isInvalidated).toBe(true)
  })

  it('keeps the cached shipment when Platform rejects the write outright', async () => {
    const { repo, cache, queryClient } = setup(async () => jsonResponse(422, { code: 'INVALID', message: 'HS code is invalid' }))
    queryClient.setQueryData(cache.declarationKey('ship-1'), new CustomsDeclaration({ id: 'decl-1', shipmentId: 'ship-1', revision: '1' }))

    await expect(repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })).rejects.toThrow('HS code is invalid')
    expect(queryClient.getQueryState(cache.declarationKey('ship-1'))?.isInvalidated).toBe(false)
  })

  it('serves a catalogue page from cache for 30 seconds, then fetches it again', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    let version = 0
    const { queryClient, queries, fetch } = setup(async () => jsonResponse(200, catalogPayload(`Item v${++version}`)))
    const catalog = () => queryClient.fetchInfiniteQuery(queries.catalog('ship-1', { limit: 50 }))

    expect((await catalog()).pages[0].items[0].name).toBe('Item v1')
    vi.advanceTimersByTime(29_999)
    expect((await catalog()).pages[0].items[0].name).toBe('Item v1')
    vi.advanceTimersByTime(1)
    expect((await catalog()).pages[0].items[0].name).toBe('Item v2')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
