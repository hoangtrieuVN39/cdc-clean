// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import {
  createElement,
  Fragment,
  type ChangeEvent,
  type PropsWithChildren,
} from 'react';
import {AppCoreProvider} from '@logiup/frontend-core/react';
import type {DataTableColumn} from '@logiup/ui';
import * as React from 'react';

import {createWebAppCore} from '@/app/di';
import {CUSTOMS_DECLARATION_SERVICE} from '@/modules/customs-declaration';
import {I18nProvider} from '../../i18n/i18n';
import App from '../../App';
import {GoodsSection} from './goods-section';

const {toastError, toastSuccess} = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('@logiup/ui', () => ({
  toast: {error: toastError, success: toastSuccess},
  AlertDialog: ({open, children}: PropsWithChildren<{open: boolean}>) =>
    open ? children : null,
  AlertDialogContent: 'div',
  AlertDialogDescription: 'p',
  AlertDialogFooter: 'div',
  AlertDialogHeader: 'div',
  AlertDialogTitle: 'h2',
  Button: 'button',
  Checkbox: ({
    checked,
    onCheckedChange,
    'aria-label': label,
  }: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
    'aria-label': string;
  }) =>
    createElement('input', {
      type: 'checkbox',
      checked,
      'aria-label': label,
      onChange: (event: ChangeEvent<HTMLInputElement>) =>
        onCheckedChange(event.currentTarget.checked),
    }),
  Dialog: ({
    children,
    onOpenChange,
  }: PropsWithChildren<{onOpenChange: (open: boolean) => void}>) =>
    createElement(
      Fragment,
      null,
      children,
      createElement('button', {
        type: 'button',
        'aria-label': 'press-escape',
        onClick: () => onOpenChange(false),
      }),
    ),
  DialogContent: ({children}: PropsWithChildren) =>
    createElement(
      'div',
      {role: 'dialog', 'aria-labelledby': 'catalog-title'},
      children,
    ),
  DialogTitle: ({children}: PropsWithChildren) =>
    createElement('h2', {id: 'catalog-title'}, children),
  Empty: 'div',
  EmptyHeader: 'div',
  EmptyMedia: 'div',
  EmptyTitle: 'div',
  EmptyDescription: 'div',
  Input: 'input',
  Spinner: 'span',
  TableCellText: ({text}: {text: string}) => text,
  TooltipProvider: ({children}: PropsWithChildren) => children,
  DataTable: <T>({
    data,
    columns,
    rowKey,
    hasMore,
    onEndReached,
    emptyState,
  }: {
    data: T[];
    columns: DataTableColumn<T>[];
    rowKey: (row: T) => string;
    hasMore?: boolean;
    onEndReached?: () => void;
    emptyState?: React.ReactNode;
  }) =>
    createElement(
      Fragment,
      null,
      data.length === 0 ? emptyState : null,
      data.map(row =>
        createElement(
          'div',
          {key: rowKey(row)},
          columns.map(column =>
            createElement(Fragment, {key: column.key}, column.render(row)),
          ),
        ),
      ),
      hasMore && onEndReached
        ? createElement('button', {
            type: 'button',
            'aria-label': 'load-more',
            onClick: onEndReached,
          })
        : null,
    ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  toastError.mockClear();
  toastSuccess.mockClear();
});

function setup(mountSection = true) {
  vi.stubGlobal('React', React);

  let imported = false;

  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const {pathname} = new URL(String(input));
      if (init?.method === 'PUT') {
        return Response.json({revision: 'r2'});
      }

      if (init?.method === 'POST') {
        imported = true;

        return Response.json({
          revision: 'r2',
          catalogImport: {
            requested: 1,
            added: 1,
            skippedDuplicates: [],
            notFound: [],
            droppedFields: [],
          },
        });
      }

      if (pathname.endsWith('/customs-declaration')) {
        return Response.json({revision: 'r1'});
      }

      if (pathname.endsWith('/goods-catalog')) {
        return Response.json({
          items: [
            {
              id: 'cat-1',
              name: 'Catalog item',
              itemCode: 'CODE',
              hsCode: null,
              originCountryCode: null,
              unit1Code: null,
              unit2Code: null,
              importTariffCode: null,
              vatTariffCode: null,
              inDeclaration: false,
            },
          ],
          nextCursor: null,
        });
      }

      return Response.json({
        items: [
          {
            id: 'goods-1',
            position: 1,
            data: {
              itemCode: null,
              hsCode: null,
              description: imported ? 'After import' : 'Original',
            },
          },
        ],
        nextCursor: null,
      });
    });

  const app = createWebAppCore({
    platformBaseUrl: 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested: false,
  });

  const declarations = app.container.resolve(CUSTOMS_DECLARATION_SERVICE);
  const readGoods = vi.spyOn(declarations, 'listGoodsItems');
  if (mountSection) {
    render(
      createElement(AppCoreProvider, {
        app,
        children: createElement(I18nProvider, {
          children: createElement(GoodsSection, {shipmentId: 'a'}),
        }),
      }),
    );
  }

  return {app, fetch, readGoods};
}

it('saves inline edits in place without reloading the goods list', async () => {
  const {fetch, readGoods} = setup();
  const input = await screen.findByDisplayValue('Original');

  const writes = () =>
    fetch.mock.calls.filter(([, init]) => init?.method === 'PUT');

  vi.useFakeTimers();

  try {
    expect((input as HTMLInputElement).style.color).toBe('');
    fireEvent.change(input, {target: {value: 'Edited'}});

    expect((input as HTMLInputElement).style.color).toBe(
      'var(--muted-foreground)',
    );

    await act(() => vi.advanceTimersByTimeAsync(59_999));
    expect(writes()).toHaveLength(0);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(writes()).toHaveLength(1);
    expect(screen.getByDisplayValue('Edited')).toBeTruthy();
    expect((input as HTMLInputElement).style.color).toBe('');
  } finally {
    vi.useRealTimers();
  }

  expect(readGoods).toHaveBeenCalledTimes(1);
});

it('keeps a trailing space while the user is still typing', async () => {
  setup();

  const input = (await screen.findByDisplayValue(
    'Original',
  )) as HTMLInputElement;

  for (const character of ' cotton') {
    fireEvent.change(input, {target: {value: input.value + character}});
  }

  expect(input.value).toBe('Original cotton');
});

it('reports a half-typed HS code only once the user leaves the cell', async () => {
  setup();
  await screen.findByDisplayValue('Original');

  const input = screen.getByRole('textbox', {name: 'Mã HS, dòng 1'});

  fireEvent.change(input, {target: {value: '610'}});
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.blur(input);
  expect(screen.getByRole('alert').textContent).toBe('Mã HS gồm 6–12 chữ số.');
});

it('saves pending edits first, then opens the catalogue', async () => {
  const {fetch} = setup();
  const respond = fetch.getMockImplementation()!;

  const {promise: saveAnswered, resolve: answerSave} =
    Promise.withResolvers<void>();

  fetch.mockImplementation(async (input, init) => {
    if (init?.method === 'PUT') {
      await saveAnswered;
    }

    return respond(input, init);
  });

  fireEvent.change(await screen.findByDisplayValue('Original'), {
    target: {value: 'Edited'},
  });

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  await screen.findByText('Đang lưu…');
  expect(screen.queryByRole('dialog')).toBeNull();
  answerSave();
  await screen.findByRole('dialog', {name: 'Nhập danh sách hàng hóa'});

  expect(
    fetch.mock.calls.filter(([, init]) => init?.method === 'PUT'),
  ).toHaveLength(1);
});

it('keeps the catalogue closed and the text in place when saving first fails', async () => {
  const {fetch} = setup();
  const respond = fetch.getMockImplementation()!;

  fetch.mockImplementation(async (input, init) =>
    init?.method === 'PUT'
      ? new Response(null, {status: 500})
      : respond(input, init),
  );

  fireEvent.change(await screen.findByDisplayValue('Original'), {
    target: {value: 'Edited'},
  });

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByDisplayValue('Edited')).toBeTruthy();
});

it('reloads the rows after a conflict, keeps the typed text and saves it on retry', async () => {
  const {fetch, readGoods} = setup();
  const respond = fetch.getMockImplementation()!;
  let isOutdated = true;

  fetch.mockImplementation(async (input, init) => {
    if (init?.method === 'PUT' && isOutdated) {
      isOutdated = false;

      return Response.json({code: 'REVISION_CONFLICT'}, {status: 409});
    }

    return respond(input, init);
  });

  fireEvent.change(await screen.findByDisplayValue('Original'), {
    target: {value: 'Edited'},
  });

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  await waitFor(() => expect(readGoods).toHaveBeenCalledTimes(2));
  await screen.findByDisplayValue('Edited');

  expect(toastError).toHaveBeenCalledWith(
    'Tờ khai đã thay đổi trên hệ thống nên vừa được tải lại. Hãy kiểm tra phần chưa lưu (nếu còn) rồi bấm Thử lại.',
  );

  expect(screen.queryByRole('dialog')).toBeNull();

  fireEvent.click(screen.getByRole('button', {name: 'Thử lại'}));
  await screen.findByText('Đã lưu');
  expect(screen.getByDisplayValue('Edited')).toBeTruthy();
});

it('asks before discarding a selection', async () => {
  setup();
  await screen.findByDisplayValue('Original');

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  const dialog = await screen.findByRole('dialog', {
    name: 'Nhập danh sách hàng hóa',
  });

  const addButton = within(dialog).getByRole('button', {name: 'Thêm'});

  expect(addButton).toHaveProperty('disabled', true);

  fireEvent.click(
    await within(dialog).findByRole('checkbox', {name: 'Catalog item'}),
  );

  expect(addButton).toHaveProperty('disabled', false);

  fireEvent.click(screen.getByRole('button', {name: 'press-escape'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Tiếp tục chọn'}));

  expect(
    within(dialog).getByRole('checkbox', {name: 'Catalog item'}),
  ).toHaveProperty('checked', true);

  fireEvent.click(screen.getByRole('button', {name: 'press-escape'}));
  fireEvent.click(await screen.findByRole('button', {name: 'Xác nhận'}));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('cannot be closed while an import is running', async () => {
  const {fetch} = setup();
  const respond = fetch.getMockImplementation()!;

  const {promise: importAnswered, resolve: answerImport} =
    Promise.withResolvers<void>();

  fetch.mockImplementation(async (input, init) => {
    if (init?.method === 'POST') {
      await importAnswered;
    }

    return respond(input, init);
  });

  await screen.findByDisplayValue('Original');

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  const dialog = await screen.findByRole('dialog', {
    name: 'Nhập danh sách hàng hóa',
  });

  fireEvent.click(
    await within(dialog).findByRole('checkbox', {name: 'Catalog item'}),
  );

  fireEvent.click(within(dialog).getByRole('button', {name: 'Thêm'}));

  within(dialog)
    .getAllByRole('button', {name: 'Hủy bỏ'})
    .forEach(button => fireEvent.click(button));

  fireEvent.click(screen.getByRole('button', {name: 'press-escape'}));
  expect(screen.queryByRole('dialog')).not.toBeNull();

  answerImport();
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await screen.findByDisplayValue('After import');
});

it('stops loading more catalogue rows after a failure until the user retries', async () => {
  const {fetch} = setup();
  const respond = fetch.getMockImplementation()!;

  fetch.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    if (!url.pathname.endsWith('/goods-catalog')) {
      return respond(input, init);
    }

    if (url.searchParams.has('cursor')) {
      return new Response(null, {status: 400});
    }

    return Response.json({
      ...(await (await respond(input, init)).json()),
      nextCursor: 'next',
    });
  });

  await screen.findByDisplayValue('Original');

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  fireEvent.click(await screen.findByRole('button', {name: 'load-more'}));

  await screen.findByRole('button', {name: 'Thử lại'});
  expect(screen.queryByRole('button', {name: 'load-more'})).toBeNull();
});

it('does not call the catalogue empty while a later page may still hold new goods', async () => {
  const {fetch} = setup();
  const respond = fetch.getMockImplementation()!;

  fetch.mockImplementation(async (input, init) => {
    const url = new URL(String(input));
    const response = await respond(input, init);
    if (!url.pathname.endsWith('/goods-catalog')) {
      return response;
    }

    const {items} = await response.json();

    return Response.json({
      items: [{...items[0], inDeclaration: true}],
      nextCursor: url.searchParams.has('cursor') ? null : 'next',
    });
  });

  await screen.findByDisplayValue('Original');

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  const loadMore = await screen.findByRole('button', {name: 'load-more'});

  expect(screen.queryByText('Không có hàng mới phù hợp')).toBeNull();

  fireEvent.click(loadMore);
  await screen.findByText('Không có hàng mới phù hợp');
});

it('reloads goods after a successful catalog import and closes the dialog', async () => {
  const {readGoods} = setup();

  await screen.findByDisplayValue('Original');

  const open = screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'});

  fireEvent.click(open);

  const dialog = await screen.findByRole('dialog', {
    name: 'Nhập danh sách hàng hóa',
  });

  fireEvent.click(
    await within(dialog).findByRole('checkbox', {name: 'Catalog item'}),
  );

  fireEvent.click(within(dialog).getByRole('button', {name: 'Thêm'}));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await screen.findByDisplayValue('After import');
  expect(toastSuccess).toHaveBeenCalledOnce();
  expect(readGoods).toHaveBeenCalledTimes(2);
});

it.each([
  ['an error', () => new Response(null, {status: 500})],
  [
    'a revision conflict',
    () => Response.json({code: 'REVISION_CONFLICT'}, {status: 409}),
  ],
])('keeps the dialog and the selection after %s', async (_label, refuse) => {
  const {fetch} = setup();
  const respond = fetch.getMockImplementation()!;

  await screen.findByDisplayValue('Original');

  fireEvent.click(
    screen.getByRole('button', {name: 'Chọn từ danh sách sẵn có'}),
  );

  const dialog = await screen.findByRole('dialog', {
    name: 'Nhập danh sách hàng hóa',
  });

  fireEvent.click(
    await within(dialog).findByRole('checkbox', {name: 'Catalog item'}),
  );

  fetch.mockImplementation(async (input, init) =>
    init?.method === 'POST' ? refuse() : respond(input, init),
  );

  fireEvent.click(within(dialog).getByRole('button', {name: 'Thêm'}));

  await waitFor(() => expect(toastError).toHaveBeenCalledOnce());
  expect(screen.queryByRole('dialog')).not.toBeNull();

  // The catalogue reloads after every import attempt, so look the row up again.
  const checkbox = await within(dialog).findByRole('checkbox', {
    name: 'Catalog item',
  });

  expect((checkbox as HTMLInputElement).checked).toBe(true);
});

it('starts a clean workflow when the shipment changes: the import dialog of the old one is gone', async () => {
  const {app} = setup(false);
  const view = render(createElement(App, {app, shipmentId: 'a'}));

  const open = await screen.findByRole('button', {
    name: 'Chọn từ danh sách sẵn có',
  });

  fireEvent.click(open);
  await screen.findByRole('dialog', {name: 'Nhập danh sách hàng hóa'});

  view.rerender(createElement(App, {app, shipmentId: 'b'}));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('keeps loaded goods visible and retries the failed next page', async () => {
  vi.stubGlobal('React', React);

  let loadMoreAttempts = 0;

  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async input => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith('/goods')) {
        return Response.json({revision: 'r1', items: [], nextCursor: null});
      }

      if (!url.searchParams.has('cursor')) {
        return Response.json({
          items: [
            {
              id: 'goods-1',
              position: 1,
              data: {itemCode: null, hsCode: null, description: 'Original'},
            },
          ],
          nextCursor: 'next',
        });
      }

      if (loadMoreAttempts++ < 3) {
        return new Response(null, {status: 503});
      }

      return Response.json({
        items: [
          {
            id: 'goods-2',
            position: 2,
            data: {itemCode: null, hsCode: null, description: 'Second page'},
          },
        ],
        nextCursor: null,
      });
    });

  const app = createWebAppCore({
    platformBaseUrl: 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested: false,
  });

  render(
    createElement(AppCoreProvider, {
      app,
      children: createElement(I18nProvider, {
        children: createElement(GoodsSection, {shipmentId: 'a'}),
      }),
    }),
  );

  await screen.findByDisplayValue('Original');
  fireEvent.click(screen.getByRole('button', {name: 'load-more'}));

  const retry = await screen.findByRole('button', {name: 'Thử lại'});

  expect(screen.getByDisplayValue('Original')).toBeTruthy();
  expect(screen.queryByRole('button', {name: 'load-more'})).toBeNull();

  fireEvent.click(retry);
  await screen.findByDisplayValue('Second page');
  expect(fetch).toHaveBeenCalledTimes(6);
});
