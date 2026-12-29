import {EventEmitter} from '@/lib/infrastructure/event-emitter';
import {
  ReadCache,
  type CacheLoad,
  type ReadPolicy,
} from '@/lib/infrastructure/read-cache';

import type {
  CustomsDeclarationEvent,
  CustomsDeclarationEventListener,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemInput,
} from '../../application';
import type {GoodsItem} from '../../domain';

const GOODS_POLICY: ReadPolicy = {freshMs: 60_000};
const CATALOG_POLICY: ReadPolicy = {freshMs: 30_000};
const CACHE_NAMESPACE = 'customs-declaration';

function patchItems(
  items: GoodsItem[],
  updates: ReadonlyMap<string, UpdateGoodsItemInput>,
): GoodsItem[] {
  return items.map(item => {
    const update = updates.get(item.id);

    return update ? item.withEdits(update) : item;
  });
}

/** Caches customs-declaration reads and publishes shipment-scoped changes. */
export class CustomsDeclarationCache {
  private readonly events = new EventEmitter<CustomsDeclarationEvent>();

  constructor(
    private readonly store: ReadCache = new ReadCache({now: () => Date.now()}),
  ) {}

  /** Builds the cache key for one goods page. */
  goodsItemsKey(shipmentId: string, request?: GoodsItemPageRequest): string {
    return `${this.shipmentPrefix(shipmentId)}goods-items:${JSON.stringify([request?.cursor ?? null, request?.limit ?? null])}`;
  }

  /** Builds the cache key for one catalogue page. */
  catalogKey(shipmentId: string, request?: GoodsCatalogPageRequest): string {
    const queryKey = [
      request?.q ?? null,
      request?.cursor ?? null,
      request?.limit ?? null,
    ];

    return `${this.shipmentPrefix(shipmentId)}catalog:${JSON.stringify(queryKey)}`;
  }

  /** Reads a goods page through the shared cache. */
  readGoodsItems(
    shipmentId: string,
    request: GoodsItemPageRequest | undefined,
    load: CacheLoad<GoodsItemPage>,
    signal?: AbortSignal,
  ): Promise<GoodsItemPage> {
    return this.store.read(
      this.goodsItemsKey(shipmentId, request),
      load,
      GOODS_POLICY,
      signal,
    );
  }

  /** Reads a catalogue page through the shared cache. */
  readCatalog(
    shipmentId: string,
    request: GoodsCatalogPageRequest | undefined,
    load: CacheLoad<GoodsCatalogPage>,
    signal?: AbortSignal,
  ): Promise<GoodsCatalogPage> {
    return this.store.read(
      this.catalogKey(shipmentId, request),
      load,
      CATALOG_POLICY,
      signal,
    );
  }

  /** Patches loaded goods pages and publishes the saved rows. */
  updateGoodsItems(
    shipmentId: string,
    updates: readonly UpdateGoodsItemInput[],
  ): void {
    if (updates.length === 0) {
      return;
    }

    const updatesById = new Map(updates.map(item => [item.id, item]));

    this.store.updateByPrefix<GoodsItemPage>(
      this.goodsItemsPrefix(shipmentId),
      page => ({
        ...page,
        items: patchItems(page.items, updatesById),
      }),
    );

    this.store.clear(this.catalogPrefix(shipmentId));
    this.emit(shipmentId, {type: 'GOODS_ITEMS_UPDATED', items: updates});
    this.emit(shipmentId, {type: 'CATALOG_INVALIDATED'});
  }

  /** Invalidates goods and catalogue: an import may have added rows, or the declaration changed elsewhere. */
  invalidateDeclaration(shipmentId: string): void {
    this.store.clear(this.goodsItemsPrefix(shipmentId));
    this.store.clear(this.catalogPrefix(shipmentId));
    this.emit(shipmentId, {type: 'GOODS_ITEMS_INVALIDATED'});
    this.emit(shipmentId, {type: 'CATALOG_INVALIDATED'});
  }

  /** Invalidates goods pages for a shipment. */
  invalidateGoods(shipmentId: string): void {
    this.store.clear(this.goodsItemsPrefix(shipmentId));
    this.emit(shipmentId, {type: 'GOODS_ITEMS_INVALIDATED'});
  }

  /** Invalidates catalogue pages for a shipment. */
  invalidateCatalog(shipmentId: string): void {
    this.store.clear(this.catalogPrefix(shipmentId));
    this.emit(shipmentId, {type: 'CATALOG_INVALIDATED'});
  }

  /** Subscribes to cache changes for one shipment. */
  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void {
    return this.events.subscribe(shipmentId, listener);
  }

  private shipmentPrefix(shipmentId: string): string {
    return `${CACHE_NAMESPACE}:${encodeURIComponent(shipmentId)}:`;
  }

  private goodsItemsPrefix(shipmentId: string): string {
    return `${this.shipmentPrefix(shipmentId)}goods-items:`;
  }

  private catalogPrefix(shipmentId: string): string {
    return `${this.shipmentPrefix(shipmentId)}catalog:`;
  }

  private emit(shipmentId: string, event: CustomsDeclarationEvent): void {
    this.events.emit(shipmentId, event);
  }
}
