// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { createElement, StrictMode, type ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createWebAppCore } from '@/app/di'
import {
  CustomsDeclaration,
  CustomsDeclarationRevisionConflictError,
  GoodsItem,
  CUSTOMS_DECLARATION_SERVICE,
  IMPORT_GOODS_FROM_CATALOG_USE_CASE,
  type CustomsDeclarationService,
} from '@/modules/customs-declaration'

import { useGoodsItems } from './use-goods-items'

function createApp(customsDeclarationMockRequested: boolean) {
  const app = createWebAppCore({
    platformBaseUrl: customsDeclarationMockRequested ? 'http://localhost:4000' : 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested,
  })
  return {
    service: app.container.resolve(CUSTOMS_DECLARATION_SERVICE),
    importUseCase: app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
  }
}

describe('useGoodsItems reactive SSOT flow', () => {
  it('updates declaration revision and goods items reactively after updateGoodsItems and importGoodsFromCatalog', async () => {
    const { service, importUseCase } = createApp(true)
    const { result } = renderHook(() => useGoodsItems(service, 'ship-1'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.declaration?.revision).toBe('1')
    expect(result.current.items).toHaveLength(2)
    expect(result.current.items[0].description).toBe('Áo thun cotton')

    // The ACK updates the declaration; the list is loaded again with fresh cursors.
    await act(async () => {
      await service.updateGoodsItems('ship-1', {
        expectedRevision: '1',
        items: [{ id: 'goods-1', itemCode: 'AT-001', hsCode: '61091000', description: 'Áo thun mới' }],
      })
    })

    await waitFor(() => expect(result.current.writeRevision).toBe('2'))
    expect(result.current.items[0].description).toBe('Áo thun mới')

    // Import: the declaration is written through and the goods list is invalidated, so it loads again.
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
  return { fetch, ...createApp(false) }
}

const declaration = (shipmentId = 'a', revision = '1') => ({ id: `decl-${shipmentId}`, shipmentId, revision })
const goodsPage = (id: string, nextCursor: string | null = null) =>
  Response.json({ items: [{ id, position: 1, data: { itemCode: null, hsCode: null, description: id } }], nextCursor })
const goodsReads = (fetch: ReturnType<typeof useHttpFixture>['fetch']) =>
  fetch.mock.calls.filter(([input]) => String(input).includes('/goods?')).length

afterEach(() => vi.restoreAllMocks())

it('restarts at page one when a later read discovers a new revision instead of using the old cursor', async () => {
  const { service } = useHttpFixture(async (path) =>
    path.startsWith('a/goods?') ? goodsPage('initial', 'old-cursor') : Response.json(declaration()))
  const readDeclaration = vi.spyOn(service, 'getDeclaration')
  const listGoods = vi.spyOn(service, 'listGoodsItems')
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.writeRevision).toBe('1'))
  readDeclaration.mockResolvedValue(new CustomsDeclaration({
    id: 'decl-a', shipmentId: 'a', revision: '2',
  }))
  listGoods.mockClear()
  listGoods.mockImplementation(async (_shipmentId, cursor) => ({
    items: [new GoodsItem({ id: cursor ? 'stale-cursor-result' : 'new-first', position: 1, itemCode: null, hsCode: null, description: null })],
    nextCursor: null,
  }))
  act(() => result.current.loadMore())
  await waitFor(() => expect(result.current.writeRevision).toBe('2'))
  expect(result.current.items.map(row => row.id)).toEqual(['new-first'])
  expect(listGoods.mock.calls.map(([, cursor]) => cursor)).toEqual([undefined])
})

it('rebuilds the loaded chain after a PUT instead of relabeling its old cursor', async () => {
  let saved = false
  const freshFirst = Promise.withResolvers<Response>()
  const { service, fetch } = useHttpFixture(async (path, init) => {
    if (init?.method === 'PUT') {
      saved = true
      return Response.json({ revision: '2' })
    }
    if (path.startsWith('a/goods?')) {
      if (path.includes('cursor=two')) return goodsPage('second')
      if (path.includes('cursor=three')) return goodsPage('updated')
      return saved ? freshFirst.promise : goodsPage('first', 'two')
    }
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
  expect(result.current.writeRevision).toBeNull()
  expect(result.current.items.map((row) => row.description)).toEqual(['first', 'second'])
  await act(async () => freshFirst.resolve(goodsPage('first', 'three')))
  await waitFor(() => expect(result.current.writeRevision).toBe('2'))
  expect(result.current.items.map((row) => row.description)).toEqual(['first', 'updated'])
  const cursors = fetch.mock.calls.filter(([, init]) => init?.method !== 'PUT')
    .map(([url]) => new URL(String(url)).searchParams.get('cursor'))
  expect(cursors).toEqual([null, 'three'])
})

it('keeps the loaded second page when a failed write makes the goods reload', async () => {
  let failed = false
  const { service } = useHttpFixture(async (path, init) => {
    if (init?.method === 'PUT') {
      failed = true
      return Response.json({ code: 'UNAVAILABLE' }, { status: 503 })
    }
    if (path.startsWith('a/goods?')) return path.includes('cursor=two') ? goodsPage('second') : goodsPage('first', 'two')
    return Response.json(declaration())
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.hasMore).toBe(true))
  act(() => result.current.loadMore())
  await waitFor(() => expect(result.current.items).toHaveLength(2))

  await act(async () => {
    await expect(service.updateGoodsItems('a', {
      expectedRevision: '1', items: [{ id: 'second', itemCode: null, hsCode: null, description: 'typed' }],
    })).rejects.toThrow()
  })
  expect(failed).toBe(true)
  await waitFor(() => expect(result.current.loading).toBe(false))
  await act(async () => {})
  expect(result.current.items.map((row) => row.id)).toEqual(['first', 'second'])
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
  expect(result.current.error).toBeNull()
  expect(result.current.hasMore).toBe(false)
  act(() => result.current.loadMore())
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['first', 'second']))
})
it('keeps loaded rows when a declaration refresh GET fails and exposes a retry state', async () => {
  let fail = false
  let listener: ((event: 'DECLARATION_UPDATED') => void) | undefined
  const service: Pick<CustomsDeclarationService, 'getDeclaration' | 'listGoodsItems' | 'subscribe'> = {
    getDeclaration: async () => {
      if (fail) throw new Error('GET 503')
      return new CustomsDeclaration({ id: 'decl-a', shipmentId: 'a', revision: '1' })
    },
    listGoodsItems: async () => ({ items: [new GoodsItem({ id: 'g1', position: 1, itemCode: null, hsCode: null, description: 'draft' })], nextCursor: null }),
    subscribe: (_shipmentId, next) => {
      listener = next
      return () => {}
    },
  }
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.writeRevision).toBe('1'))
  fail = true
  act(() => listener?.('DECLARATION_UPDATED'))
  await waitFor(() => expect(result.current.error).toBeInstanceOf(Error))
  expect(result.current.items[0].description).toBe('draft')
  fail = false
  act(() => result.current.reload())
  await waitFor(() => expect(result.current.error).toBeNull())
  expect(result.current.items[0].description).toBe('draft')
})

it('shows the imported rows when an import finishes before the initial goods request', async () => {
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
  expect(result.current.declaration?.revision).toBe('2')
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

it('joins the first load on reload and ignores its late result after a shipment change', async () => {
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
  const { result, rerender } = renderHook(({ shipmentId }) => useGoodsItems(service, shipmentId), {
    initialProps: { shipmentId: 'a' },
  })
  await waitFor(() => expect(pending).toHaveLength(1))
  act(() => result.current.reload())
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(pending).toHaveLength(1)
  rerender({ shipmentId: 'b' })
  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['from-b']))
  await act(async () => pending[0](goodsPage('from-a')))
  expect(result.current.items.map((row) => row.id)).toEqual(['from-b'])
  expect(result.current.declaration?.shipmentId).toBe('b')
})

it('refreshes only the current shipment after it changes', async () => {
  const { service } = createApp(true)
  const listGoods = vi.spyOn(service, 'listGoodsItems')
  const { result, rerender } = renderHook(({ shipmentId }) => useGoodsItems(service, shipmentId), {
    initialProps: { shipmentId: 'a' },
  })
  await waitFor(() => expect(result.current.loading).toBe(false))
  rerender({ shipmentId: 'b' })
  await waitFor(() => expect(result.current.declaration?.shipmentId).toBe('b'))
  listGoods.mockClear()

  await act(() => service.updateGoodsItems('a', {
    expectedRevision: '1', items: [{ id: 'goods-1', itemCode: null, hsCode: null, description: 'Only A' }],
  }))
  expect(listGoods).not.toHaveBeenCalled()
  expect(result.current.items[0].description).toBe('Áo thun cotton')

  await act(() => service.updateGoodsItems('b', {
    expectedRevision: '1', items: [{ id: 'goods-1', itemCode: null, hsCode: null, description: 'Only B' }],
  }))
  expect(result.current.items[0].description).toBe('Only B')
  expect(listGoods.mock.calls.map(([shipmentId]) => shipmentId)).toEqual(['b'])
})

it('lets two screens of one shipment share a single fetch', async () => {
  const { service, fetch } = useHttpFixture(async (path) =>
    path.startsWith('a/goods?') ? goodsPage('first') : Response.json(declaration()),
  )
  const first = renderHook(() => useGoodsItems(service, 'a'))
  const second = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(first.result.current.items).toHaveLength(1))
  await waitFor(() => expect(second.result.current.items).toHaveLength(1))
  expect(goodsReads(fetch)).toBe(1)
})

it('does not let a declaration read that started before a save replace the saved revision', async () => {
  const { promise: firstRead, resolve: releaseFirstRead } = Promise.withResolvers<Response>()
  let declarationReads = 0
  const { service } = useHttpFixture(async (path, init) => {
    if (init?.method === 'PUT') return Response.json({ revision: '2' })
    if (path.startsWith('a/goods?')) return goodsPage('first')
    declarationReads += 1
    return declarationReads === 1 ? firstRead : Response.json(declaration('a', '2'))
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(declarationReads).toBe(1))
  expect(result.current.items).toEqual([])

  await act(() => service.updateGoodsItems('a', { expectedRevision: '1', items: [] }))
  await act(async () => releaseFirstRead(Response.json(declaration('a', '1'))))

  await waitFor(() => expect(result.current.declaration?.revision).toBe('2'))
  expect(result.current.declaration?.revision).toBe('2')
})

it.each([
  [503, true],
  [422, false],
])('refetches the shipment after a save that fails with %i only when it may have been applied', async (status, refetches) => {
  const { service, fetch } = useHttpFixture(async (path, init) => {
    if (init?.method === 'PUT') return Response.json({ code: 'X', message: 'failed' }, { status })
    return path.startsWith('a/goods?') ? goodsPage('first') : Response.json(declaration())
  })
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.loading).toBe(false))
  fetch.mockClear()

  await act(async () => {
    await expect(service.updateGoodsItems('a', { expectedRevision: '1', items: [] })).rejects.toThrow()
  })

  if (refetches) await waitFor(() => expect(goodsReads(fetch)).toBe(1))
  else await new Promise((resolve) => setTimeout(resolve, 20))
  expect(goodsReads(fetch)).toBe(refetches ? 1 : 0)
})

it('loads under StrictMode, whose remount cancels and restarts the first reads at once', async () => {
  const { service } = useHttpFixture(async (path, init) => {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, 5)
      init?.signal?.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(init.signal?.reason)
      })
    })
    return path.startsWith('a/goods?') ? goodsPage('first') : Response.json(declaration())
  })
  const strict = ({ children }: { children: ReactNode }) => createElement(StrictMode, null, children)
  const { result } = renderHook(() => useGoodsItems(service, 'a'), { wrapper: strict })

  await waitFor(() => expect(result.current.items.map((row) => row.id)).toEqual(['first']))
  expect(result.current.error).toBeNull()
  expect(result.current.declaration?.revision).toBe('1')
})

it('stops reading for a shipment once its screen unmounts, and reads the newest cache on remount', async () => {
  const { service } = createApp(true)
  const listGoods = vi.spyOn(service, 'listGoodsItems')
  const first = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(first.result.current.loading).toBe(false))
  first.unmount()
  listGoods.mockClear()

  await service.updateGoodsItems('a', {
    expectedRevision: '1', items: [{ id: 'goods-1', itemCode: null, hsCode: null, description: 'Saved while away' }],
  })
  expect(listGoods).not.toHaveBeenCalled()

  const second = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(second.result.current.loading).toBe(false))
  expect(second.result.current.items[0].description).toBe('Saved while away')
  expect(second.result.current.declaration?.revision).toBe('2')
})

it('does not read again when an import adds nothing, and reads the shipment again when it adds rows', async () => {
  const { service, importUseCase } = createApp(true)
  const listGoods = vi.spyOn(service, 'listGoodsItems')
  const getDeclaration = vi.spyOn(service, 'getDeclaration')
  const { result } = renderHook(() => useGoodsItems(service, 'a'))
  await waitFor(() => expect(result.current.loading).toBe(false))
  listGoods.mockClear()
  getDeclaration.mockClear()

  await act(() => importUseCase.execute('a', { expectedRevision: '1', catalogItemIds: ['cat-1'] }))
  expect(listGoods).not.toHaveBeenCalled()
  expect(getDeclaration).not.toHaveBeenCalled()
  expect(result.current.declaration?.revision).toBe('1')

  await act(() => importUseCase.execute('a', { expectedRevision: '1', catalogItemIds: ['cat-2'] }))
  await waitFor(() => expect(result.current.declaration?.revision).toBe('2'))
  expect(listGoods).toHaveBeenCalled()
  expect(result.current.items.map((row) => row.itemCode)).toContain('QJ-002')
})
