// @vitest-environment jsdom
import {act, renderHook, waitFor} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';

import {createWebAppCore} from '@/app/di';
import {GOODS_CATALOG_SERVICE} from '@/modules/customs-declaration';

import {useGoodsCatalog} from './use-goods-catalog';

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
});

function setup() {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async input => {
      const {pathname, searchParams} = new URL(String(input));
      if (pathname.endsWith('/customs-declaration')) {
        return Response.json({revision: 'r1'});
      }

      const q = searchParams.get('q');

      return Response.json({
        items: q
          ? [catalogItem(`match-${q}`)]
          : [catalogItem('cat-1', true), catalogItem('cat-2')],
        nextCursor: null,
      });
    });

  const app = createWebAppCore({
    platformBaseUrl: 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested: false,
  });

  const service = app.container.resolve(GOODS_CATALOG_SERVICE);

  const catalogReads = () =>
    fetch.mock.calls.filter(([input]) =>
      String(input).includes('/goods-catalog'),
    ).length;

  const render = () => renderHook(() => useGoodsCatalog(service, 'a'));

  return {fetch, catalogReads, render, service};
}

afterEach(() => vi.restoreAllMocks());

it('hides rows already in the declaration and searches Platform with the debounced text', async () => {
  const {fetch, render} = setup();
  const {result} = render();

  await waitFor(() =>
    expect(result.current.list.items.map(item => item.id)).toEqual(['cat-2']),
  );

  act(() => result.current.filter.setSearch('áo'));

  await waitFor(
    () =>
      expect(result.current.list.items.map(item => item.id)).toEqual([
        'match-áo',
      ]),
    {timeout: 2000},
  );

  expect(fetch.mock.calls.map(([input]) => String(input)).at(-1)).toContain(
    `q=${encodeURIComponent('áo')}`,
  );
});

it('reads the catalogue from Platform again on reload', async () => {
  const {catalogReads, render} = setup();
  const {result} = render();

  await waitFor(() => expect(result.current.list.loading).toBe(false));
  expect(catalogReads()).toBe(1);

  act(() => result.current.list.reload());
  await waitFor(() => expect(catalogReads()).toBe(2));
});

it('resets on catalogue invalidation and unsubscribes on unmount', async () => {
  const {catalogReads, render, service} = setup();
  const {result, unmount} = render();

  await waitFor(() => expect(result.current.list.loading).toBe(false));

  act(() => service.refresh('a'));
  await waitFor(() => expect(catalogReads()).toBe(2));
  unmount();
  act(() => service.refresh('a'));
  expect(catalogReads()).toBe(2);
});

it('keeps the selected tab usable when the catalogue search fails', async () => {
  const {fetch, render} = setup();
  const {result} = render();

  await waitFor(() => expect(result.current.list.items).toHaveLength(1));
  act(() => result.current.selection.toggleSelected(result.current.list.items[0]));

  fetch.mockImplementation(async () => new Response(null, {status: 400}));
  act(() => result.current.filter.setSearch('cat'));

  await waitFor(() => expect(result.current.list.error).not.toBeNull(), {
    timeout: 2000,
  });

  act(() => result.current.filter.setActiveTab('SELECTED'));
  expect(result.current.list.error).toBeNull();
  expect(result.current.list.items.map(item => item.id)).toEqual(['cat-2']);
});
