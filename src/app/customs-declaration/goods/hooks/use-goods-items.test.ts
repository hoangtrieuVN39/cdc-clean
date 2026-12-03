// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createWebAppCore } from '@/app/di'
import {
  CustomsDeclarationRevisionConflictError,
  CUSTOMS_DECLARATION_SERVICE,
  IMPORT_GOODS_FROM_CATALOG_USE_CASE,
} from '@/modules/customs-declaration'

import { useGoodsItems } from './use-goods-items'

function createTestServices() {
  const app = createWebAppCore({
    platformBaseUrl: 'http://localhost:4000',
    mode: 'test',
    customsDeclarationMockRequested: true,
  })
  return {
    service: app.container.resolve(CUSTOMS_DECLARATION_SERVICE),
    importUseCase: app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
  }
}

describe('useGoodsItems reactive SSOT flow', () => {
  it('updates declaration revision and goods items reactively after updateGoodsItems and importGoodsFromCatalog', async () => {
    const { service, importUseCase } = createTestServices()
    const { result } = renderHook(() => useGoodsItems(service, 'ship-1'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.declaration?.revision).toBe('1')
    expect(result.current.items).toHaveLength(2)
    expect(result.current.items[0].description).toBe('Áo thun cotton')

    // Write-through update: declaration revision + item description update from cache automatically
    await act(async () => {
      await service.updateGoodsItems('ship-1', {
        expectedRevision: '1',
        items: [{ id: 'goods-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun mới' }],
      })
    })

    expect(result.current.declaration?.revision).toBe('2')
    expect(result.current.items[0].description).toBe('Áo thun mới')

    // Multi-port workflow import: declaration updates from cache & list invalidation triggers reload
    await act(async () => {
      await importUseCase.execute('ship-1', {
        expectedRevision: '2',
        catalogItemIds: ['cat-2'],
      })
    })

    await waitFor(() => expect(result.current.items).toHaveLength(3))
    expect(result.current.declaration?.revision).toBe('3')
    expect(result.current.items[2].itemCode).toBe('QJ-002')
  })
})

function useHttpFixture(fetchImpl: (path: string, init?: RequestInit) => Promise<Response>) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const { pathname, search } = new URL(String(input))
    return fetchImpl(pathname.replace('/api/v1/shipments/', '').replace('/customs-declaration', '') + search, init)
  })
  const app = createWebAppCore({
    platformBaseUrl: 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested: false,
  })
  return {
    fetch,
    service: app.container.resolve(CUSTOMS_DECLARATION_SERVICE),
    importUseCase: app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
  }
}

const declaration = (shipmentId = 'a', revision = '1') => ({ id: `decl-${shipmentId}`, shipmentId, revision })
const goodsPage = (id: string, nextCursor: string | null = null) =>
  Response.json({ items: [{ id, position: 1, data: { itemCode: null, hsCode: null, description: id } }], nextCursor })

afterEach(() => vi.restoreAllMocks())

it('patches the loaded second page without fetching goods again', async () => {
  const { service, fetch } = useHttpFixture(async (path, init) => {
    if (init?.method === 'PUT') return Response.json({ revision: '2' })
    if (path.startsWith('a/goods?')) return path.includes('cursor=two') ? goodsPage('second') : goodsPage('first', 'two')
    return Response.json(declaration())
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.hasMore).toBe(true))
  act(() => result.current.loadMore())
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['first', 'second']))
  fetch.mockClear()
  await act(() => service.updateGoodsItems('a', {
    expectedRevision: '1', items: [{ id: 'second', itemCode: null, hsCode: null, description: 'updated' }],
  }))
  expect(result.current.items.map((row) => row.description)).toEqual(['first', 'updated'])
  expect(fetch.mock.calls.map(([, init]) => init?.method)).toEqual(['PUT'])
})

it('keeps loaded rows when loading more fails and retries the same cursor', async () => {
  let secondReads = 0
  const { service } = useHttpFixture(async (path) => {
    if (path.includes('cursor=two')) {
      secondReads += 1
      return secondReads === 1 ? Response.json({}, { status: 400 }) : goodsPage('second')
    }
    return path.startsWith('a/goods?') ? goodsPage('first', 'two') : Response.json(declaration())
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.hasMore).toBe(true))
  act(() => result.current.loadMore())
  await waitFor(() => expect(result.current.loadMoreError).not.toBeNull())
  expect(result.current.items.map((row) => row.id)).toEqual(['first'])
  expect(result.current.hasMore).toBe(false)
  act(() => result.current.loadMore())
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['first', 'second']))
})

it('restarts the first page when an import finishes before the initial goods request', async () => {
  const { promise: old, resolve: releaseOld } = Promise.withResolvers<Response>()
  let imported = false
  const { service, importUseCase } = useHttpFixture(async (path, init) => {
    if (init?.method === 'POST') {
      imported = true
      return Response.json({
        ...declaration('a', '2'),
        catalogImport: { requested: 1, added: 1, skippedDuplicates: [], notFound: [], droppedFields: [] },
      })
    }
    if (path.startsWith('a/goods?')) return imported ? goodsPage('imported') : old
    return Response.json(declaration())
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.declaration?.revision).toBe('1'))
  await act(() => importUseCase.execute('a', { expectedRevision: '1', catalogItemIds: ['cat-2'] }))
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['imported']))
  await act(async () => releaseOld(goodsPage('stale')))
  expect(result.current.items.map((row) => row.id)).toEqual(['imported'])
})

it('reloads goods and revision on a write conflict', async () => {
  let conflict = false
  const { service } = useHttpFixture(async (path, init) => {
    if (init?.method === 'PUT') {
      conflict = true
      return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })
    }
    if (path.startsWith('a/goods?')) return goodsPage(conflict ? 'new' : 'old')
    return Response.json(declaration('a', conflict ? '2' : '1'))
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.loading).toBe(false))
  await act(async () => {
    await expect(service.updateGoodsItems('a', { expectedRevision: '1', items: [] }))
      .rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)
  })
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['new']))
  expect(result.current.declaration?.revision).toBe('2')
})

it('discards late goods results after reload and shipment change', async () => {
  const pending: Array<(response: Response) => void> = []
  const { service } = useHttpFixture(async (path) => {
    if (path.startsWith('a/goods?')) {
      const { promise, resolve } = Promise.withResolvers<Response>()
      pending.push(resolve)
      return promise
    }
    if (path.startsWith('b/goods?')) return goodsPage('from-b')
    return Response.json(declaration(path))
  })
  const { result, rerender } = renderHook(({ shipmentId }) => useGoodsItems(service, shipmentId), { initialProps: { shipmentId: 'a' } })
  await waitFor(() => expect(pending).toHaveLength(1))
  act(() => result.current.reload())
  await waitFor(() => expect(pending).toHaveLength(2))
  await act(async () => pending[0](goodsPage('before-reload')))
  expect(result.current.items).toEqual([])
  rerender({ shipmentId: 'b' })
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['from-b']))
  await act(async () => pending[1](goodsPage('from-a')))
  expect(result.current.items.map((row) => row.id)).toEqual(['from-b'])
  expect(result.current.declaration?.shipmentId).toBe('b')
})
