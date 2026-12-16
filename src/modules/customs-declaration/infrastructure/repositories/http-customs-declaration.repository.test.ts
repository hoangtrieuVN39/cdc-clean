import { describe, expect, it, vi } from 'vitest'

import { createPlatformApiClient } from '@/lib/infrastructure/platform-api'
import type { CustomsDeclarationEvent } from '../../application'
import { CustomsDeclarationCache } from '../cache/customs-declaration.cache'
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
  let now = 0
  const cache = new CustomsDeclarationCache({ now: () => now })
  const fetch = vi.fn(fetchImpl)
  const repo = new HttpCustomsDeclarationRepository(createPlatformApiClient({ basePath: 'https://platform.test', fetchImpl: fetch }), cache)
  const events: CustomsDeclarationEvent[] = []
  repo.subscribe('ship-1', (event) => events.push(event))
  const declarationReads = () => fetch.mock.calls.filter(([input, init]) => !init?.method && input.endsWith('/customs-declaration')).length
  return { repo, fetch, events, declarationReads, advance: (ms: number) => (now += ms) }
}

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

  it('shares one Platform call between reads of the same page and answers later ones from cache', async () => {
    const { repo, fetch } = setup(async () => jsonResponse(200, goodsItemsPayload()))

    await Promise.all([repo.listGoodsItems('ship-1', { limit: 50 }), repo.listGoodsItems('ship-1', { limit: 50 })])
    await repo.listGoodsItems('ship-1', { limit: 50 })

    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('writes the acknowledged revision but fetches the goods page again after a save', async () => {
    let saved = false
    const { repo, events, fetch } = setup(async (input, init) => {
      if (init?.method === 'PUT') {
        saved = true
        return jsonResponse(200, { revision: '2' })
      }
      if (input.includes('/goods') && saved) {
        return jsonResponse(200, { items: [], nextCursor: 'new-cursor' })
      }
      return jsonResponse(200, input.includes('/goods') ? goodsItemsPayload() : declarationPayload('1'))
    })
    await repo.getDeclaration('ship-1')
    await repo.listGoodsItems('ship-1', { limit: 50 })
    fetch.mockClear()

    await repo.updateGoodsItems('ship-1', {
      expectedRevision: '1',
      items: [{ id: 'g-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo mới' }],
    })

    expect((await repo.getDeclaration('ship-1')).revision).toBe('2')
    expect((await repo.listGoodsItems('ship-1', { limit: 50 })).nextCursor).toBe('new-cursor')
    expect(fetch.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['PUT', 'GET'])
    expect(events).toEqual(['DECLARATION_UPDATED', 'GOODS_ITEMS_UPDATED', 'CATALOG_INVALIDATED'])
  })

  it('does not replace R3 or its cached cursor when the R2 save acknowledgement arrives late', async () => {
    const ack = Promise.withResolvers<Response>()
    let revision = '1'
    const { repo, fetch, advance, events } = setup(async (input, init) => {
      if (init?.method === 'PUT') return ack.promise
      if (input.includes('/goods')) return jsonResponse(200, { ...goodsItemsPayload('Read under R3'), nextCursor: 'r3-cursor' })
      return jsonResponse(200, declarationPayload(revision))
    })
    await repo.getDeclaration('ship-1')
    const saving = repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })

    revision = '3'
    advance(60_001)
    expect((await repo.getDeclaration('ship-1')).revision).toBe('3')
    await repo.listGoodsItems('ship-1', { limit: 50 })
    fetch.mockClear()

    ack.resolve(jsonResponse(200, { revision: '2' }))
    await expect(saving).resolves.toEqual({ revision: '2' })
    expect((await repo.getDeclaration('ship-1')).revision).toBe('3')
    expect((await repo.listGoodsItems('ship-1', { limit: 50 })).nextCursor).toBe('r3-cursor')
    expect(fetch).not.toHaveBeenCalled()
    expect(events).toEqual([])
  })

  it('checks an external revision change before sending a catalog import against a fresh cached revision', async () => {
    let revision = '1'
    const { repo, fetch, events } = setup(async (_input, init) => init?.method === 'POST'
      ? jsonResponse(409, { code: 'REVISION_CONFLICT' })
      : jsonResponse(200, declarationPayload(revision)))
    await repo.getDeclaration('ship-1')
    revision = '2'
    fetch.mockClear()

    await expect(repo.importGoodsFromCatalog('ship-1', {
      expectedRevision: '1', catalogItemIds: ['cat-1'],
    })).rejects.toMatchObject({ name: 'CustomsDeclarationRevisionConflictError' })
    expect(fetch.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['GET'])
    expect(events).toContain('CATALOG_INVALIDATED')
    expect((await repo.getDeclaration('ship-1')).revision).toBe('2')
  })

  it.each([
    ['Platform fails', () => jsonResponse(503, { code: 'UNAVAILABLE' })],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('invalidates the cached shipment when a write may have been applied but %s', async (_case, failWrite) => {
    const { repo, events, declarationReads } = setup(async (_input, init) =>
      init?.method === 'PUT' ? failWrite() : jsonResponse(200, declarationPayload('1')),
    )
    await repo.getDeclaration('ship-1')

    await expect(repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })).rejects.toThrow()

    expect(events).toEqual(['DECLARATION_UPDATED', 'GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED'])
    await repo.getDeclaration('ship-1')
    expect(declarationReads()).toBe(2)
  })

  it('keeps the cached shipment when Platform rejects the write outright', async () => {
    const { repo, events, declarationReads } = setup(async (_input, init) =>
      init?.method === 'PUT'
        ? jsonResponse(422, { code: 'INVALID', message: 'HS code is invalid' })
        : jsonResponse(200, declarationPayload('1')),
    )
    await repo.getDeclaration('ship-1')

    await expect(repo.updateGoodsItems('ship-1', { expectedRevision: '1', items: [] })).rejects.toThrow('HS code is invalid')

    expect(events).toEqual([])
    await repo.getDeclaration('ship-1')
    expect(declarationReads()).toBe(1)
  })

  it('serves a catalogue page from cache for 30 seconds, then fetches it again', async () => {
    let version = 0
    const { repo, fetch, advance } = setup(async () => jsonResponse(200, catalogPayload(`Item v${++version}`)))
    const catalog = () => repo.listGoodsCatalog('ship-1', { limit: 50 })

    expect((await catalog()).items[0].name).toBe('Item v1')
    advance(30_000)
    expect((await catalog()).items[0].name).toBe('Item v1')
    advance(1)
    expect((await catalog()).items[0].name).toBe('Item v2')
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
