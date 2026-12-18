// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { createWebAppCore } from '@/app/di'
import { CustomsDeclarationRevisionConflictError, GOODS_CATALOG_SERVICE, IMPORT_GOODS_FROM_CATALOG_USE_CASE } from '@/modules/customs-declaration'

import { useGoodsCatalogImport } from './use-goods-catalog-import'
import type { GoodsImportEffect } from '../model/goods-import-effect'

const catalogItem = (id: string, inDeclaration = false) => ({
  id,
  name: id,
  itemCode: id.toUpperCase(),
  hsCode: '61091000',
  originCountryCode: 'VN',
  unit1Code: 'PCE',
  unit2Code: null,
  importTariffCode: null,
  vatTariffCode: null,
  inDeclaration,
})

function setup() {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'POST') return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })
    const url = new URL(String(input))
    if (url.pathname.endsWith('/customs-declaration')) return Response.json({ id: 'decl-a', shipmentId: 'a', revision: '1' })
    const q = url.searchParams.get('q')
    return Response.json({ items: q ? [catalogItem(`match-${q}`)] : [catalogItem('cat-1', true), catalogItem('cat-2')], nextCursor: null })
  })
  const app = createWebAppCore({ platformBaseUrl: 'http://platform.test', mode: 'test', customsDeclarationMockRequested: false })
  const catalogReads = () => fetch.mock.calls.filter(([input]) => String(input).includes('/goods-catalog')).length
  const render = () =>
    renderHook(() =>
      useGoodsCatalogImport(
        app.container.resolve(GOODS_CATALOG_SERVICE),
        app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
        'a',
        '1',
        (signal, run) => run('1', signal),
      ),
    )
  return { fetch, catalogReads, render, app }
}

afterEach(() => vi.restoreAllMocks())

it('pre-checks rows already in the declaration and searches Platform with the debounced text', async () => {
  const { fetch, render } = setup()
  const { result } = render()
  await waitFor(() => expect(result.current.visibleItems.map((item) => item.id)).toEqual(['cat-1', 'cat-2']))
  expect([...result.current.selectedIds]).toEqual(['cat-1'])

  vi.useFakeTimers()
  try {
    act(() => result.current.setSearch('áo'))
    await act(async () => vi.advanceTimersByTime(299))
    expect(fetch).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTime(1))
    expect(result.current.visibleItems.map((item) => item.id)).toEqual(['match-áo'])
    expect(fetch.mock.calls.map(([input]) => String(input)).at(-1)).toContain(`q=${encodeURIComponent('áo')}`)
  } finally {
    vi.useRealTimers()
  }
})

it('answers from the cached catalogue when the dialog opens again', async () => {
  const { catalogReads, render } = setup()
  const first = render()
  await waitFor(() => expect(first.result.current.loading).toBe(false))
  first.unmount()

  const second = render()
  await waitFor(() => expect(second.result.current.visibleItems).toHaveLength(2))
  expect(catalogReads()).toBe(1)
})

it('loads the catalogue again when the repository says its markers moved', async () => {
  const { catalogReads, render, app } = setup()
  const { result } = render()
  await waitFor(() => expect(result.current.loading).toBe(false))

  await act(async () => {
    await expect(
      app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE).execute('a', { expectedRevision: '1', catalogItemIds: ['cat-2'] }),
    ).rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)
  })

  await waitFor(() => expect(catalogReads()).toBe(2))
  expect(result.current.visibleItems).toHaveLength(2)
})

it('reads the catalogue from Platform again on reload even while the cached page is fresh', async () => {
  const { catalogReads, render } = setup()
  const { result } = render()
  await waitFor(() => expect(result.current.loading).toBe(false))
  expect(catalogReads()).toBe(1)

  act(() => result.current.reload())

  await waitFor(() => expect(catalogReads()).toBe(2))
})

it('reloads the catalogue and keeps the selection after a conflicted import', async () => {
  const { render, catalogReads } = setup()
  const { result } = render()
  await waitFor(() => expect(result.current.canImport).toBe(true))
  act(() => result.current.toggleSelected('cat-2'))
  let effect!: GoodsImportEffect
  await act(async () => { effect = await result.current.submit() })
  expect(effect).toMatchObject({ close: false, toast: { tone: 'error' } })
  await waitFor(() => expect(catalogReads()).toBe(2))
  expect([...result.current.selectedIds].sort()).toEqual(['cat-1', 'cat-2'])
  expect(result.current.canImport).toBe(true)
})

it('sends the revision the write queue holds, not the one the dialog opened with', async () => {
  const { app, fetch } = setup()
  const postBodies: unknown[] = []
  fetch.mockImplementation(async (input, init) => {
    if (init?.method === 'POST') {
      postBodies.push(JSON.parse(String(init.body)))
      return Response.json({
        id: 'decl-a', shipmentId: 'a', revision: '3',
        catalogImport: { requested: 1, added: 1, skippedDuplicates: [], notFound: [], droppedFields: [] },
      })
    }
    if (new URL(String(input)).pathname.endsWith('/customs-declaration')) {
      return Response.json({ id: 'decl-a', shipmentId: 'a', revision: '2' })
    }
    return Response.json({ items: [catalogItem('cat-1'), catalogItem('cat-2')], nextCursor: null })
  })
  const { result } = renderHook(() => useGoodsCatalogImport(
    app.container.resolve(GOODS_CATALOG_SERVICE),
    app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
    'a', '1', (signal, run) => run('2', signal),
  ))
  await waitFor(() => expect(result.current.visibleItems).toHaveLength(2))
  act(() => result.current.toggleSelected('cat-2'))
  let effect!: GoodsImportEffect
  await act(async () => { effect = await result.current.submit() })
  expect(postBodies).toEqual([{ expectedRevision: '2', catalogItemIds: ['cat-2'] }])
  expect(effect.close).toBe(true)
})

it('does not post results for the previous query during debounce and refresh', async () => {
  const { render, fetch } = setup()
  const { result } = render()
  await waitFor(() => expect(result.current.canImport).toBe(true))
  act(() => result.current.setSearch('new search'))
  expect(result.current.canImport).toBe(false)
  await act(async () => { await result.current.submit() })
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0)
})

it('does not read the catalogue after its dialog unmounts', async () => {
  const { render, app } = setup()
  const read = vi.spyOn(app.container.resolve(GOODS_CATALOG_SERVICE), 'listCatalog')
  const dialog = render()
  await waitFor(() => expect(dialog.result.current.visibleItems).toHaveLength(2))
  dialog.unmount()
  read.mockClear()

  await act(async () => {
    await expect(
      app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE).execute('a', { expectedRevision: '1', catalogItemIds: ['cat-2'] }),
    ).rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)
  })
  expect(read).not.toHaveBeenCalled()
})
