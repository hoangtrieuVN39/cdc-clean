// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createElement, Fragment, type ChangeEvent, type PropsWithChildren } from 'react'
import { AppCoreProvider } from '@logiup/frontend-core/react'
import type { DataTableColumn } from '@logiup/ui'
import * as React from 'react'

import { createWebAppCore } from '@/app/di'
import { CUSTOMS_DECLARATION_SERVICE, GOODS_CATALOG_SERVICE } from '@/modules/customs-declaration'
import { I18nProvider } from '../../i18n/i18n'
import App from '../../App'
import { GoodsSection } from './goods-section'

const { toastError } = vi.hoisted(() => ({ toastError: vi.fn() }))
vi.mock('@logiup/ui', () => ({
  toast: { error: toastError, success: vi.fn() },
  // Keep the feature components and cell renderers real without windowing or browser-only portals.
  AlertDialog: ({ open, children }: PropsWithChildren<{ open: boolean }>) => open ? children : null,
  AlertDialogContent: 'div',
  AlertDialogDescription: 'p',
  AlertDialogFooter: 'div',
  AlertDialogHeader: 'div',
  AlertDialogTitle: 'h2',
  Button: 'button',
  Checkbox: ({ checked, onCheckedChange, 'aria-label': label }: {
    checked: boolean
    onCheckedChange: (checked: boolean) => void
    'aria-label': string
  }) => createElement('input', {
    type: 'checkbox', checked, 'aria-label': label,
    onChange: (event: ChangeEvent<HTMLInputElement>) => onCheckedChange(event.currentTarget.checked),
  }),
  Dialog: ({ children }: PropsWithChildren) => children,
  DialogContent: ({ children }: PropsWithChildren) =>
    createElement('div', { role: 'dialog', 'aria-labelledby': 'catalog-title' }, children),
  DialogTitle: ({ children }: PropsWithChildren) => createElement('h2', { id: 'catalog-title' }, children),
  Empty: 'div',
  EmptyHeader: 'div',
  EmptyMedia: 'div',
  EmptyTitle: 'div',
  EmptyDescription: 'div',
  Input: 'input',
  Spinner: 'span',
  TableCellText: ({ text }: { text: string }) => text,
  TooltipProvider: ({ children }: PropsWithChildren) => children,
  DataTable: <T,>({ data, columns, rowKey }: {
    data: T[]
    columns: DataTableColumn<T>[]
    rowKey: (row: T) => string
  }) => data.map((row) => createElement('div', { key: rowKey(row) },
    columns.map((column) => createElement(Fragment, { key: column.key }, column.render(row))),
  )),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  toastError.mockClear()
})

function setup(mountSection = true) {
  // frontend-core ships TSX source, which Vitest transforms without Next's automatic JSX runtime.
  vi.stubGlobal('React', React)
  let conflicted = false
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input))
    if (init?.method === 'POST' || init?.method === 'PUT') {
      conflicted = true
      return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })
    }
    if (pathname.endsWith('/goods-catalog')) {
      return Response.json({ items: [{
        id: 'cat-1', name: conflicted ? 'Updated catalog item' : 'Catalog item',
        itemCode: 'CODE', hsCode: null, originCountryCode: null, unit1Code: null,
        unit2Code: null, importTariffCode: null, vatTariffCode: null, inDeclaration: false,
      }], nextCursor: null })
    }
    if (pathname.endsWith('/goods')) {
      return Response.json({ items: [{
        id: 'goods-1', position: 1,
        data: { itemCode: null, hsCode: null, description: conflicted ? 'Updated on server' : 'Original' },
      }], nextCursor: null })
    }
    return Response.json({ id: 'decl-1', shipmentId: 'a', revision: conflicted ? '2' : '1' })
  })
  const app = createWebAppCore({ platformBaseUrl: 'http://platform.test', mode: 'test', customsDeclarationMockRequested: false })
  const declarations = app.container.resolve(CUSTOMS_DECLARATION_SERVICE)
  const catalog = app.container.resolve(GOODS_CATALOG_SERVICE)
  // Count calls at the public read seam, before transport deduplication can hide two reloads.
  const readDeclaration = vi.spyOn(declarations, 'getDeclaration')
  const readGoods = vi.spyOn(declarations, 'listGoodsItems')
  const readCatalog = vi.spyOn(catalog, 'listCatalog')
  if (mountSection) {
    render(createElement(AppCoreProvider, { app, children: createElement(I18nProvider, {
      children: createElement(GoodsSection, { shipmentId: 'a' }),
    }) }))
  }
  return { app, fetch, readDeclaration, readGoods, readCatalog }
}

it('refreshes declaration and goods once after an autosave conflict and discards the rejected draft', async () => {
  const { fetch, readDeclaration, readGoods } = setup()
  const input = await screen.findByDisplayValue('Original')
  await act(async () => {
    fireEvent.change(input, { target: { value: 'Rejected draft' } })
    fireEvent.blur(input)
  })
  await screen.findByDisplayValue('Updated on server')
  expect(screen.queryByDisplayValue('Rejected draft')).toBeNull()
  expect(toastError).toHaveBeenCalledOnce()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  expect(readDeclaration).toHaveBeenCalledTimes(2)
  expect(readGoods).toHaveBeenCalledTimes(2)
})

it('refreshes all three reads once after an import conflict without closing the dialog', async () => {
  const { fetch, readDeclaration, readGoods, readCatalog } = setup()
  const open = await screen.findByRole('button', { name: 'Chọn từ danh sách sẵn có' })
  await waitFor(() => expect(open).toHaveProperty('disabled', false))
  fireEvent.click(open)
  const dialog = await screen.findByRole('dialog', { name: 'Nhập danh sách hàng hóa' })
  await within(dialog).findByRole('checkbox', { name: 'Catalog item' })
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy bỏ' })[0])
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

  fireEvent.click(open)
  const reopened = await screen.findByRole('dialog', { name: 'Nhập danh sách hàng hóa' })
  fireEvent.click(await within(reopened).findByRole('checkbox', { name: 'Catalog item' }))
  fireEvent.click(within(reopened).getByRole('button', { name: 'Thêm' }))
  await within(reopened).findByRole('checkbox', { name: 'Updated catalog item' })
  expect(screen.getByRole('dialog')).toBe(reopened)
  expect(toastError).toHaveBeenCalledOnce()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  expect(readDeclaration).toHaveBeenCalledTimes(2)
  expect(readGoods).toHaveBeenCalledTimes(2)
  expect(readCatalog).toHaveBeenCalledTimes(3) // initial, reopen, one conflict refresh
})

it('starts a clean workflow when the shipment changes: the import dialog of the old one is gone', async () => {
  const { app } = setup(false)
  const view = render(createElement(App, { app, shipmentId: 'a' }))
  const open = await screen.findByRole('button', { name: 'Chọn từ danh sách sẵn có' })
  await waitFor(() => expect(open).toHaveProperty('disabled', false))
  fireEvent.click(open)
  await screen.findByRole('dialog', { name: 'Nhập danh sách hàng hóa' })

  view.rerender(createElement(App, { app, shipmentId: 'b' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})
