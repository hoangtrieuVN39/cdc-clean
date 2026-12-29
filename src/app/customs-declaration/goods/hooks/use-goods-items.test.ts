// @vitest-environment jsdom
import {act, renderHook, waitFor} from '@testing-library/react';
import {StrictMode} from 'react';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {createWebAppCore} from '@/app/di';
import {CUSTOMS_DECLARATION_SERVICE} from '@/modules/customs-declaration';

import {useGoodsItems} from './use-goods-items';

function createMockService() {
  const app = createWebAppCore({
    platformBaseUrl: 'http://localhost:4000',
    mode: 'test',
    customsDeclarationMockRequested: true,
  });

  return app.container.resolve(CUSTOMS_DECLARATION_SERVICE);
}

function useHttpFixture(
  fetchImpl: (path: string, init?: RequestInit) => Promise<Response>,
) {
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input, init) => {
      const {pathname, search} = new URL(String(input));
      if (pathname.endsWith('/customs-declaration')) {
        return Promise.resolve(Response.json({revision: 'r1'}));
      }

      return fetchImpl(
        pathname
          .replace('/api/v1/shipments/', '')
          .replace('/customs-declaration', '') + search,
        init,
      );
    });

  const app = createWebAppCore({
    platformBaseUrl: 'http://platform.test',
    mode: 'test',
    customsDeclarationMockRequested: false,
  });

  return {fetch, service: app.container.resolve(CUSTOMS_DECLARATION_SERVICE)};
}

const goodsPage = (id: string, nextCursor: string | null = null) =>
  Response.json({
    items: [
      {id, position: 1, data: {itemCode: null, hsCode: null, description: id}},
    ],
    nextCursor,
  });

afterEach(() => vi.restoreAllMocks());

describe('useGoodsItems', () => {
  it('rereads once for the current shipment and stops listening when it leaves', async () => {
    const service = createMockService();
    const read = vi.spyOn(service, 'listGoodsItems');

    const {result, rerender, unmount} = renderHook(
      ({id}) => useGoodsItems(service, id),
      {
        initialProps: {id: 'ship-1'},
        wrapper: StrictMode,
      },
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    read.mockClear();
    act(() => service.refreshGoodsItems('ship-1'));
    expect(read).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(result.current.loading).toBe(false));

    rerender({id: 'ship-2'});
    await waitFor(() => expect(result.current.loading).toBe(false));
    read.mockClear();
    act(() => service.refreshGoodsItems('ship-1'));
    expect(read).not.toHaveBeenCalled();

    unmount();
    act(() => service.refreshGoodsItems('ship-2'));
    expect(read).not.toHaveBeenCalled();
  });

  it('loads goods items and patches edited rows in place', async () => {
    const service = createMockService();
    const {result} = renderHook(() => useGoodsItems(service, 'ship-1'));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toHaveLength(2);
    expect(result.current.items[0].description).toBe('Áo thun cotton');

    await act(() =>
      service.updateGoodsItems('ship-1', {
        items: [
          {
            id: 'goods-1',
            itemCode: 'AT-001',
            hsCode: '61091000',
            description: 'Áo thun mới',
          },
        ],
      }),
    );

    expect(result.current.items[0].description).toBe('Áo thun mới');
  });

  it('keeps loaded rows when loading more fails and retries the same cursor', async () => {
    let secondReads = 0;

    const {service} = useHttpFixture(async path => {
      if (path.includes('cursor=two')) {
        secondReads += 1;

        return secondReads === 1
          ? Response.json({}, {status: 400})
          : goodsPage('second');
      }

      return goodsPage('first', 'two');
    });

    const {result} = renderHook(() => useGoodsItems(service, 'a'));

    await waitFor(() => expect(result.current.hasMore).toBe(true));

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.loadMoreError).not.toBeNull());
    expect(result.current.error).toBeNull();
    expect(result.current.items.map(row => row.id)).toEqual(['first']);
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());

    await waitFor(() =>
      expect(result.current.items.map(row => row.id)).toEqual([
        'first',
        'second',
      ]),
    );
  });

  it('reloads from scratch when reload is called', async () => {
    let calls = 0;

    const {service} = useHttpFixture(async () => {
      calls += 1;

      return goodsPage(calls === 1 ? 'old' : 'new');
    });

    const {result} = renderHook(() => useGoodsItems(service, 'a'));

    await waitFor(() =>
      expect(result.current.items.map(row => row.id)).toEqual(['old']),
    );

    act(() => result.current.reload());

    await waitFor(() =>
      expect(result.current.items.map(row => row.id)).toEqual(['new']),
    );
  });

  it('switches shipment cleanly when shipmentId changes', async () => {
    const {service} = useHttpFixture(async path =>
      path.startsWith('b/') ? goodsPage('from-b') : goodsPage('from-a'),
    );

    const {result, rerender} = renderHook(
      ({shipmentId}) => useGoodsItems(service, shipmentId),
      {
        initialProps: {shipmentId: 'a'},
      },
    );

    await waitFor(() =>
      expect(result.current.items.map(row => row.id)).toEqual(['from-a']),
    );

    rerender({shipmentId: 'b'});

    await waitFor(() =>
      expect(result.current.items.map(row => row.id)).toEqual(['from-b']),
    );
  });
});
