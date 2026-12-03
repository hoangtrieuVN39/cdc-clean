// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { createWebAppCore } from '@/app/di'
import { appQueryWrapper } from '@/app/customs-declaration/test-utils'
import { GOODS_CATALOG_SERVICE, IMPORT_GOODS_FROM_CATALOG_USE_CASE } from '@/modules/customs-declaration'
import { QUERY_CLIENT } from '@/shared/di/tokens'

import { useGoodsCatalogImport } from './use-goods-catalog-import'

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
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const q = new URL(String(input)).searchParams.get('q')
    return Response.json({ items: q ? [catalogItem(`match-${q}`)] : [catalogItem('cat-1', true), catalogItem('cat-2')], nextCursor: null })
  })
  const app = createWebAppCore({ platformBaseUrl: 'http://platform.test', mode: 'test', customsDeclarationMockRequested: false })
  const catalogReads = () => fetch.mock.calls.filter(([input]) => String(input).includes('/goods-catalog')).length
  const render = () =>
    renderHook(
      () => useGoodsCatalogImport(app.container.resolve(GOODS_CATALOG_SERVICE), app.container.resolve(IMPORT_GOODS_FROM_CATALOG_USE_CASE), 'a', '1'),
      { wrapper: appQueryWrapper(app.container.resolve(QUERY_CLIENT)) },
    )
  return { fetch, catalogReads, render }
}

afterEach(() => vi.restoreAllMocks())

it('pre-checks rows already in the declaration and searches Platform with the debounced text', async () => {
  const { fetch, render } = setup()
  const { result } = render()
  await waitFor(() => expect(result.current.visibleItems.map((item) => item.id)).toEqual(['cat-1', 'cat-2']))
  expect([...result.current.selectedIds]).toEqual(['cat-1'])

  act(() => result.current.setSearch('áo'))
  await waitFor(() => expect(result.current.visibleItems.map((item) => item.id)).toEqual(['match-áo']), { timeout: 2000 })
  expect(fetch.mock.calls.map(([input]) => String(input)).at(-1)).toContain(`q=${encodeURIComponent('áo')}`)
})

it('shows the cached catalogue at once when the dialog opens again', async () => {
  const { catalogReads, render } = setup()
  const first = render()
  await waitFor(() => expect(first.result.current.loading).toBe(false))
  first.unmount()

  const second = render()
  expect(second.result.current.loading).toBe(false)
  expect(second.result.current.visibleItems).toHaveLength(2)
  expect(catalogReads()).toBe(1)
})
