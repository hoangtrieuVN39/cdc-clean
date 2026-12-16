// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createElement, Fragment, type ChangeEvent, type PropsWithChildren } from 'react'
import { AppCoreProvider } from '@logiup/frontend-core/react'
import type { DataTableColumn } from '@logiup/ui'
import * as React from 'react'

import { createWebAppCore } from '@/app/di'
import { CUSTOMS_DECLARATION_SERVICE } from '@/modules/customs-declaration'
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
  DataTable: <T,>({ data, columns, rowKey, hasMore, onEndReached }: {
    data: T[]
    columns: DataTableColumn<T>[]
    rowKey: (row: T) => string
    hasMore?: boolean
    onEndReached?: () => void
  }) => createElement('div', {},
    createElement('div', {}, columns.map((column) => createElement(Fragment, { key: column.key }, column.header))),
    data.map((row) => createElement('div', { key: rowKey(row) },
      columns.map((column) => createElement(Fragment, { key: column.key }, column.render(row))))),
    hasMore && createElement('button', { type: 'button', onClick: onEndReached }, 'Load next page'),
  ),
}))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  toastError.mockClear()
})

function setup(
  mountSection = true,
  catalogResponse?: (url: URL) => Response,
  writeResponse?: (method: string, body: string) => Promise<Response>,
) {
  // frontend-core ships TSX source, which Vitest transforms without Next's automatic JSX runtime.
  vi.stubGlobal('React', React)
  let conflicted = false
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(String(input))
    const { pathname } = url
    if (init?.method === 'POST' || init?.method === 'PUT') {
      if (writeResponse) return writeResponse(init.method, String(init.body))
      conflicted = true
      return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })
    }
    if (pathname.endsWith('/goods-catalog')) {
      if (catalogResponse) return catalogResponse(url)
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
  // Declaration bookends share the cache; only the transport indicates extra declaration requests.
  const declarationGets = () => fetch.mock.calls.filter(([input, init]) =>
    new URL(String(input)).pathname.endsWith('/customs-declaration') && (init?.method ?? 'GET') === 'GET').length
  const readGoods = vi.spyOn(declarations, 'listGoodsItems')
  if (mountSection) {
    render(createElement(AppCoreProvider, { app, children: createElement(I18nProvider, {
      children: createElement(GoodsSection, { shipmentId: 'a' }),
    }) }))
  }
  return { app, fetch, declarationGets, readGoods }
}

it.each(['declaration', 'goods'])('blocks writing a whole row while %s reload finishes first', async (first) => {
  vi.stubGlobal('React', React)
  const reads = {
    declaration: Promise.withResolvers<Response>(),
    goods: Promise.withResolvers<Response>(),
  }
  let reloading = false
  const decl = (revision: string) => Response.json({ id: 'decl', shipmentId: 'a', revision })
  const page = (hsCode: string) => Response.json({
    items: [{ id: 'goods-1', position: 1, data: { itemCode: 'CODE', hsCode, description: 'Original' } }],
    nextCursor: null,
  })
  const put = vi.fn(() => Response.json({ revision: '3' }))
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PUT') return put()
    const goods = new URL(String(input)).pathname.endsWith('/goods')
    if (reloading) return reads[goods ? 'goods' : 'declaration'].promise
    return goods ? page('61091000') : decl('1')
  })
  const app = createWebAppCore({ platformBaseUrl: 'http://platform.test', mode: 'test', customsDeclarationMockRequested: false })
  render(createElement(App, { app, shipmentId: 'a' }))
  await screen.findByDisplayValue('Original')

  reloading = true
  const service = app.container.resolve(CUSTOMS_DECLARATION_SERVICE)
  // A conflict clears both caches; the supplied draft belongs to the previous known pair.
  vi.mocked(globalThis.fetch).mockImplementationOnce(async () => Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 }))
  await act(async () => {
    await expect(service.updateGoodsItems('a', { expectedRevision: '1', items: [] })).rejects.toThrow()
  })
  await act(async () => {
    if (first === 'declaration') reads.declaration.resolve(decl('2'))
    else reads.goods.resolve(page('62034200'))
  })
  const description = screen.getByRole('textbox', { name: /Mô tả hàng hóa/ })
  fireEvent.change(description, { target: { value: 'My pending description' } })
  fireEvent.blur(description)
  expect(put).not.toHaveBeenCalled()
  expect(description).toHaveProperty('value', 'My pending description')
  await act(async () => {
    if (first === 'declaration') reads.goods.resolve(page('62034200'))
    else reads.declaration.resolve(decl('2'))
  })
  expect(put).not.toHaveBeenCalled()
  expect(description).toHaveProperty('value', 'My pending description')
})

it('keeps the goods grid and newer draft visible when a refresh fails after a save', async () => {
  const pending = Promise.withResolvers<Response>()
  const { readGoods, fetch } = setup(true, undefined, () => pending.promise)
  const input = await screen.findByDisplayValue('Original')
  readGoods.mockRejectedValueOnce(new Error('GET goods failed'))

  fireEvent.change(input, { target: { value: 'Sent edit' } })
  fireEvent.blur(input)
  await waitFor(() => expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1))
  fireEvent.change(input, { target: { value: 'Newer draft' } })
  await act(async () => pending.resolve(Response.json({ revision: '2' })))

  const retry = await screen.findByRole('button', { name: 'Tải lại để đối chiếu' })
  expect(screen.getByDisplayValue('Newer draft')).toBe(input)
  fireEvent.click(retry)
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Tải lại để đối chiếu' })).toBeNull())
  expect(screen.getByDisplayValue('Newer draft')).toBe(input)
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
})

it('refreshes declaration and goods once after a save conflict, keeping the rejected draft without replaying it', async () => {
  const { fetch, declarationGets, readGoods } = setup()
  const input = await screen.findByDisplayValue('Original')
  await act(async () => {
    fireEvent.change(input, { target: { value: 'Rejected draft' } })
    fireEvent.blur(input)
  })
  await waitFor(() => expect(readGoods).toHaveBeenCalledTimes(2))
  expect(screen.getByDisplayValue('Rejected draft')).toBe(input)
  fireEvent.blur(input)
  expect(input.getAttribute('title')).toContain('Updated on server')
  expect(toastError).toHaveBeenCalledOnce()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
  expect(declarationGets()).toBe(2)
  expect(readGoods).toHaveBeenCalledTimes(2)
})

it.each([200, 409, 504])('does not POST a queued selection after a save invalidates the catalog (PUT status %s)', async (status) => {
  const pending = Promise.withResolvers<Response>()
  const writes: Array<{ method: string; body: unknown }> = []
  setup(true, undefined, async (method, body) => {
    writes.push({ method, body: JSON.parse(body) })
    if (method === 'PUT') return pending.promise
    return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })
  })
  const input = await screen.findByDisplayValue('Original')
  fireEvent.change(input, { target: { value: 'Held draft' } })
  fireEvent.blur(input)
  await waitFor(() => expect(writes).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: 'Chọn từ danh sách sẵn có' }))
  const dialog = screen.getByRole('dialog', { name: 'Nhập danh sách hàng hóa' })
  const selection = await within(dialog).findByRole('checkbox', { name: 'Catalog item' })
  fireEvent.click(selection)
  const add = within(dialog).getByRole('button', { name: 'Thêm' })
  fireEvent.click(add)
  expect(writes).toHaveLength(1)

  await act(async () => pending.resolve(
    status === 200
      ? Response.json({ revision: '2' })
      : Response.json({ code: status === 409 ? 'REVISION_CONFLICT' : 'UNAVAILABLE' }, { status }),
  ))

  expect(writes.map(({ method }) => method)).toEqual(['PUT'])
  expect(add).toHaveProperty('disabled', true)
  if (status !== 200) expect(screen.getByDisplayValue('Held draft')).toBe(input)
  expect(selection).toHaveProperty('checked', true)
})

it('saves exactly once on Enter and its blur, but not while composing or for unchanged and invalid cells', async () => {
  const pending = Promise.withResolvers<Response>()
  const writes: unknown[] = []
  setup(true, undefined, async (_method, body) => {
    writes.push(JSON.parse(body))
    return pending.promise
  })
  const description = await screen.findByDisplayValue('Original')
  fireEvent.focus(description)
  fireEvent.keyDown(description, { key: 'Enter' })
  fireEvent.blur(description)
  expect(writes).toHaveLength(0)

  const hsCode = screen.getByRole('textbox', { name: /Mã HS/ })
  fireEvent.change(hsCode, { target: { value: 'invalid' } })
  fireEvent.keyDown(hsCode, { key: 'Enter' })
  fireEvent.blur(hsCode)
  expect(writes).toHaveLength(0)
  fireEvent.change(hsCode, { target: { value: '' } })

  fireEvent.compositionStart(description)
  fireEvent.change(description, { target: { value: 'Tiếng Việt' } })
  fireEvent.keyDown(description, { key: 'Enter', isComposing: true })
  fireEvent.blur(description)
  expect(writes).toHaveLength(0)
  fireEvent.compositionEnd(description)
  await act(async () => {
    fireEvent.keyDown(description, { key: 'Enter' })
    fireEvent.blur(description)
  })
  expect(writes).toHaveLength(1)
  expect(writes[0]).toMatchObject({ items: [{ id: 'goods-1', description: 'Tiếng Việt' }] })
  await act(async () => pending.resolve(Response.json({ revision: '2' })))
})

it('refreshes all three reads once after an import conflict without closing the dialog', async () => {
  const { fetch, declarationGets, readGoods } = setup()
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
  const selection = await within(reopened).findByRole('checkbox', { name: 'Updated catalog item' })
  expect(selection).toHaveProperty('checked', true)
  expect(within(reopened).getByRole('button', { name: 'Thêm' })).toHaveProperty('disabled', true)
  expect(screen.getByRole('dialog')).toBe(reopened)
  expect(toastError).toHaveBeenCalledOnce()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
  expect(declarationGets()).toBe(3)
  expect(readGoods).toHaveBeenCalledTimes(2)
  expect(fetch.mock.calls.filter(([input, init]) =>
    (init?.method ?? 'GET') === 'GET' && new URL(String(input)).pathname.endsWith('/goods-catalog'),
  )).toHaveLength(2) // initial load and one conflict refresh; reopen uses the cache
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


it('keeps a deleted row draft visible until the user discards it without another write', async () => {
  const { fetch, app } = setup(false)
  let deleted = false
  fetch.mockImplementation(async (input, init) => {
    if (init?.method === 'PUT') {
      deleted = true
      return Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })
    }
    const url = new URL(String(input))
    if (url.pathname.endsWith('/goods')) return Response.json({
      items: deleted ? [] : [{ id: 'g1', position: 1, data: { itemCode: null, hsCode: null, description: 'Original' } }],
      nextCursor: null,
    })
    return Response.json({ id: 'decl-a', shipmentId: 'a', revision: deleted ? '2' : '1' })
  })
  render(createElement(App, { app, shipmentId: 'a' }))
  const description = await screen.findByDisplayValue('Original')
  fireEvent.change(description, { target: { value: 'Draft for deleted row' } })
  fireEvent.blur(description)
  await screen.findByText('Draft for deleted row')
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ bản nháp' }))
  expect(screen.queryByText('Draft for deleted row')).toBeNull()
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(1)
})

it('keeps the draft when canceling a shipment change and only switches after explicit discard', async () => {
  const { fetch, app } = setup(false)
  const view = render(createElement(App, { app, shipmentId: 'a' }))
  const original = await screen.findByDisplayValue('Original')
  fireEvent.change(original, { target: { value: 'Leave me here' } })
  view.rerender(createElement(App, { app, shipmentId: 'b' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Ở lại' }))
  expect(screen.getByDisplayValue('Leave me here')).toBe(original)
  expect(fetch.mock.calls.some(([input]) => String(input).includes('/shipments/b/'))).toBe(false)
  view.rerender(createElement(App, { app, shipmentId: 'c' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Bỏ bản nháp và chuyển' }))
  await screen.findByDisplayValue('Original')
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'PUT')).toHaveLength(0)
})

it('guards dialog close and shipment change while a catalog POST is in flight', async () => {
  const held = Promise.withResolvers<Response>()
  const { app, fetch } = setup(false, undefined, async () => held.promise)
  const view = render(createElement(App, { app, shipmentId: 'a' }))
  const open = await screen.findByRole('button', { name: 'Chọn từ danh sách sẵn có' })
  await waitFor(() => expect(open).toHaveProperty('disabled', false))
  fireEvent.click(open)
  const dialog = screen.getByRole('dialog')
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'Catalog item' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm' }))
  await waitFor(() => expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1))

  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  expect(unload.defaultPrevented).toBe(true)
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy bỏ' })[0])
  fireEvent.click(await screen.findByRole('button', { name: 'Tiếp tục chọn' }))
  expect(screen.getByRole('dialog')).toBe(dialog)
  view.rerender(createElement(App, { app, shipmentId: 'b' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Ở lại' }))
  expect(screen.getByRole('dialog')).toBe(dialog)
  expect(fetch.mock.calls.some(([input]) => String(input).includes('/shipments/b/'))).toBe(false)
  view.rerender(createElement(App, { app, shipmentId: 'c' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Bỏ bản nháp và chuyển' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  await act(async () => { held.resolve(Response.json({ code: 'REVISION_CONFLICT' }, { status: 409 })) })
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
})

it('requires a fresh explicit selection when reopening a dialog after abandoning a transmitted import', async () => {
  const held = Promise.withResolvers<Response>()
  const { app, fetch } = setup(false, () => Response.json({
    items: [{
      id: 'cat-1', name: 'Marked item', itemCode: null, hsCode: null, originCountryCode: null,
      unit1Code: null, unit2Code: null, importTariffCode: null, vatTariffCode: null, inDeclaration: true,
    }], nextCursor: null,
  }), async () => held.promise)
  render(createElement(App, { app, shipmentId: 'a' }))
  const open = await screen.findByRole('button', { name: 'Chọn từ danh sách sẵn có' })
  await waitFor(() => expect(open).toHaveProperty('disabled', false))
  fireEvent.click(open)
  const dialog = screen.getByRole('dialog')
  await within(dialog).findByRole('checkbox', { name: 'Marked item' })
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Thêm' })).toHaveProperty('disabled', false))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Thêm' }))
  await waitFor(() => expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1))
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Hủy bỏ' })[0])
  fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }))
  await act(async () => { held.resolve(Response.json({ code: 'UNAVAILABLE' }, { status: 504 })) })
  await waitFor(() => expect(open).toHaveProperty('disabled', false))
  fireEvent.click(open)
  const reopened = screen.getByRole('dialog')
  const marked = await within(reopened).findByRole('checkbox', { name: 'Marked item' })
  await waitFor(() => expect(marked).toHaveProperty('checked', true))
  expect(within(reopened).getByRole('button', { name: 'Thêm' })).toHaveProperty('disabled', true)
  expect(fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1)
})

it('keeps drafts in two goods cells while both are edited', async () => {
  setup()
  const description = await screen.findByDisplayValue('Original')
  const itemCode = screen.getByRole('textbox', { name: /Mã hàng/ })
  fireEvent.change(itemCode, { target: { value: 'CODE-DRAFT' } })
  fireEvent.change(description, { target: { value: 'DESCRIPTION-DRAFT' } })
  expect(screen.getByDisplayValue('CODE-DRAFT')).toBe(itemCode)
  expect(screen.getByDisplayValue('DESCRIPTION-DRAFT')).toBe(description)
})
