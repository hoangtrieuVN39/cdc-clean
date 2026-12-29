import {describe, expect, it, vi} from 'vitest';

import {ReadCache} from '@/lib/infrastructure/read-cache';
import {GoodsItem} from '../../domain';
import type {GoodsCatalogPage, GoodsItemPage} from '../../application';
import type {CustomsDeclarationEvent} from '../../application';
import {CustomsDeclarationCache} from './customs-declaration.cache';

const page = (
  items: GoodsItem[],
  nextCursor: string | null = null,
): GoodsItemPage => ({items, nextCursor});

const catalog = (): GoodsCatalogPage => ({items: [], nextCursor: null});

const item = (id: string, description: string) =>
  new GoodsItem({id, position: 1, itemCode: 'A', hsCode: 'H', description});

function setup() {
  let now = 0;
  const store = new ReadCache({now: () => now});
  const cache = new CustomsDeclarationCache(store);
  const events: CustomsDeclarationEvent[] = [];
  const unsubscribe = cache.subscribe('ship-1', event => events.push(event));

  return {
    cache,
    store,
    events,
    unsubscribe,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('CustomsDeclarationCache', () => {
  it('shares a read and serves the fresh value until expiry', async () => {
    const {cache, advance} = setup();
    const load = vi.fn(async () => page([item('g1', 'old')]));

    await Promise.all([
      cache.readGoodsItems('ship-1', {limit: 50}, load),
      cache.readGoodsItems('ship-1', {limit: 50}, load),
    ]);

    expect(load).toHaveBeenCalledOnce();

    await cache.readGoodsItems('ship-1', {limit: 50}, load);
    expect(load).toHaveBeenCalledOnce();

    advance(60_001);
    await cache.readGoodsItems('ship-1', {limit: 50}, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('cancels a shared load only after every waiter aborts', async () => {
    const {cache} = setup();
    let loadSignal: AbortSignal | undefined;

    const load = (_signal: AbortSignal) => {
      loadSignal = _signal;

      return new Promise<GoodsItemPage>(() => undefined);
    };

    const first = new AbortController();
    const second = new AbortController();

    const firstRead = cache.readGoodsItems(
      'ship-1',
      {limit: 50},
      load,
      first.signal,
    );

    const secondRead = cache.readGoodsItems(
      'ship-1',
      {limit: 50},
      load,
      second.signal,
    );

    first.abort();
    await expect(firstRead).rejects.toBeDefined();
    expect(loadSignal?.aborted).toBe(false);

    second.abort();
    await expect(secondRead).rejects.toBeDefined();
    expect(loadSignal?.aborted).toBe(true);
  });

  it('patches loaded goods pages and emits an update event', async () => {
    const {cache, store, events} = setup();

    await cache.readGoodsItems('ship-1', {limit: 50}, async () =>
      page([item('g1', 'old')]),
    );

    cache.updateGoodsItems('ship-1', [
      {id: 'g1', itemCode: 'B', hsCode: 'H2', description: 'new'},
    ]);

    const key = cache.goodsItemsKey('ship-1', {limit: 50});

    expect(store.get<GoodsItemPage>(key)?.items[0]).toMatchObject({
      id: 'g1',
      description: 'new',
      itemCode: 'B',
    });

    expect(events).toEqual([
      {
        type: 'GOODS_ITEMS_UPDATED',
        items: [{id: 'g1', itemCode: 'B', hsCode: 'H2', description: 'new'}],
      },
      {type: 'CATALOG_INVALIDATED'},
    ]);
  });

  it('invalidates catalogue pages and stops notifying after unsubscribe', async () => {
    const {cache, store, events, unsubscribe} = setup();

    await cache.readCatalog('ship-1', {limit: 50}, async () => catalog());

    const key = cache.catalogKey('ship-1', {limit: 50});

    cache.invalidateCatalog('ship-1');
    expect(store.get<GoodsCatalogPage>(key)).toBeUndefined();
    expect(events).toEqual([{type: 'CATALOG_INVALIDATED'}]);

    unsubscribe();
    cache.invalidateDeclaration('ship-1');
    expect(events).toEqual([{type: 'CATALOG_INVALIDATED'}]);
  });

  it('does not let an invalidated read overwrite the next state', async () => {
    const {cache, store} = setup();
    let resolveOld!: (value: GoodsCatalogPage) => void;

    const oldRead = cache.readCatalog(
      'ship-1',
      {limit: 50},
      () =>
        new Promise(resolve => {
          resolveOld = resolve;
        }),
    );

    const current = {items: [], nextCursor: 'current'};

    cache.invalidateCatalog('ship-1');
    await cache.readCatalog('ship-1', {limit: 50}, async () => current);
    resolveOld({items: [], nextCursor: 'stale'});

    await expect(oldRead).resolves.toBe(current);

    expect(
      store.get<GoodsCatalogPage>(cache.catalogKey('ship-1', {limit: 50})),
    ).toBe(current);
  });

  it('keeps a load that ignored abort from replacing a later read', async () => {
    const {cache} = setup();
    const controller = new AbortController();
    const discarded = Promise.withResolvers<GoodsCatalogPage>();

    const read = cache.readCatalog(
      'ship-1',
      undefined,
      () => discarded.promise,
      controller.signal,
    );

    controller.abort();
    await expect(read).rejects.toThrow();

    const current = {items: [], nextCursor: 'current'};

    await cache.readCatalog('ship-1', undefined, async () => current);
    discarded.resolve({items: [], nextCursor: 'discarded'});
    await discarded.promise;

    await expect(
      cache.readCatalog('ship-1', undefined, async () => catalog()),
    ).resolves.toBe(current);
  });
});
