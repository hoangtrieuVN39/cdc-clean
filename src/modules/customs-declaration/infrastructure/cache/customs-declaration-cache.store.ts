import type { CacheLoader, CacheManager } from '@/lib/infrastructure/cache-manager'
import { notifyListeners, reportListenerError, type ListenerErrorHandler } from '@/lib/infrastructure/listener-error'

import type {
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsItemPage,
  GoodsItemPageRequest,
  GoodsItemsChange,
  UpdateGoodsItemInput,
} from '../../application'
import { CustomsDeclaration, GoodsItem } from '../../domain'

/** A `cache-first` read answers from cache only while the copy is younger than this; older, it refetches. */
const CACHE_FIRST_MAX_AGE_MS = 60_000
/** The catalogue changes rarely: served from cache, revalidated after 30s, dropped after 5 min. */
const GOODS_CATALOG_FRESH_TTL_MS = 30_000
const GOODS_CATALOG_STALE_TTL_MS = 5 * 60_000

/**
 * Encapsulates cache keys, snapshots, write-through patches, invalidation, and subscriptions
 * for the customs-declaration module so HTTP and Mock repositories share identical cache semantics.
 *
 * Every write-through or invalidation moves the shipment to a new epoch. A read takes `epoch()` before
 * it calls Platform and passes it back when storing, so a response that left Platform before the
 * write can never replace what the write cached.
 */
export class CustomsDeclarationCacheStore {
  private readonly goodsListeners = new Map<string, Set<(change: GoodsItemsChange) => void>>()
  private readonly epochs = new Map<string, number>()

  constructor(
    private readonly cache: CacheManager,
    private readonly namespace = 'customs-declaration',
    private readonly onListenerError: ListenerErrorHandler = reportListenerError,
  ) {}

  epoch(shipmentId: string): number {
    return this.epochs.get(shipmentId) ?? 0
  }

  private isCurrent(shipmentId: string, readEpoch: number | undefined): boolean {
    return readEpoch === undefined || readEpoch === this.epoch(shipmentId)
  }

  private advanceEpoch(shipmentId: string): void {
    this.epochs.set(shipmentId, this.epoch(shipmentId) + 1)
  }

  declarationKey(shipmentId: string): string {
    return `${this.namespace}.declaration:${shipmentId}`
  }

  goodsItemsPrefix(shipmentId: string): string {
    return `${this.namespace}.goods-items:${shipmentId}:`
  }

  goodsItemsKey(shipmentId: string, request?: GoodsItemPageRequest): string {
    return `${this.goodsItemsPrefix(shipmentId)}${JSON.stringify([request?.cursor, request?.limit])}`
  }

  catalogPrefix(shipmentId: string): string {
    return `${this.namespace}.goods-catalog:${shipmentId}:`
  }

  catalogKey(shipmentId: string, request?: GoodsCatalogPageRequest): string {
    return `${this.catalogPrefix(shipmentId)}${JSON.stringify(request ?? {})}`
  }

  // --- Snapshots & Subscriptions ---

  /** The cached declaration, however old: what the screen shows. */
  getDeclaration(shipmentId: string): CustomsDeclaration | null {
    return this.cache.get<CustomsDeclaration>(this.declarationKey(shipmentId)) ?? null
  }

  /** The cached declaration if a `cache-first` read may still answer with it. */
  getFreshDeclaration(shipmentId: string): CustomsDeclaration | null {
    return this.cache.get<CustomsDeclaration>(this.declarationKey(shipmentId), { maxAgeMs: CACHE_FIRST_MAX_AGE_MS }) ?? null
  }

  /** Stores a read result; returns false, storing nothing, when the shipment changed after `readEpoch`. */
  setDeclaration(shipmentId: string, declaration: CustomsDeclaration, readEpoch?: number): boolean {
    if (!this.isCurrent(shipmentId, readEpoch)) return false
    this.cache.set(this.declarationKey(shipmentId), declaration)
    return true
  }

  subscribeDeclaration(shipmentId: string, listener: () => void): () => void {
    return this.cache.subscribe(this.declarationKey(shipmentId), listener)
  }

  /** The cached page, however old: what the screen shows. */
  getGoodsItems(shipmentId: string, request?: GoodsItemPageRequest): GoodsItemPage | null {
    return this.cache.get<GoodsItemPage>(this.goodsItemsKey(shipmentId, request)) ?? null
  }

  /** The cached page if a `cache-first` read may still answer with it. */
  getFreshGoodsItems(shipmentId: string, request?: GoodsItemPageRequest): GoodsItemPage | null {
    return this.cache.get<GoodsItemPage>(this.goodsItemsKey(shipmentId, request), { maxAgeMs: CACHE_FIRST_MAX_AGE_MS }) ?? null
  }

  /**
   * One catalogue page, stale-while-revalidate. `load` is told when it runs as a background refresh,
   * which outlives the caller and so must not use the caller's signal.
   */
  readCatalog(shipmentId: string, request: GoodsCatalogPageRequest | undefined, load: CacheLoader<GoodsCatalogPage>): Promise<GoodsCatalogPage> {
    return this.cache.run(this.catalogKey(shipmentId, request), load, {
      policy: 'stale-while-revalidate',
      freshTtlMs: GOODS_CATALOG_FRESH_TTL_MS,
      staleTtlMs: GOODS_CATALOG_STALE_TTL_MS,
    })
  }

  /** Stores a read result; returns false, storing nothing, when the shipment changed after `readEpoch`. */
  setGoodsItems(shipmentId: string, request: GoodsItemPageRequest | undefined, page: GoodsItemPage, readEpoch?: number): boolean {
    if (!this.isCurrent(shipmentId, readEpoch)) return false
    this.cache.set(this.goodsItemsKey(shipmentId, request), page)
    this.publishGoodsChange(shipmentId, 'updated')
    return true
  }

  subscribeGoodsItems(shipmentId: string, listener: (change: GoodsItemsChange) => void): () => void {
    let listeners = this.goodsListeners.get(shipmentId)
    if (!listeners) {
      listeners = new Set()
      this.goodsListeners.set(shipmentId, listeners)
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.goodsListeners.delete(shipmentId)
    }
  }

  private publishGoodsChange(shipmentId: string, change: GoodsItemsChange): void {
    notifyListeners(this.goodsListeners.get(shipmentId) ?? [], [change], this.onListenerError)
  }

  // --- Write-through & Invalidation ---

  applyGoodsItemsUpdate(shipmentId: string, revision: string, items: readonly UpdateGoodsItemInput[]): void {
    this.advanceEpoch(shipmentId)
    this.cache.update<CustomsDeclaration>(
      this.declarationKey(shipmentId),
      (curr) => new CustomsDeclaration({ id: curr.id, shipmentId: curr.shipmentId, revision }),
    )

    const updates = new Map(items.map((item) => [item.id, item]))
    this.cache.updateByPrefix<GoodsItemPage>(this.goodsItemsPrefix(shipmentId), (page) => {
      const first = page.items.findIndex((item) => updates.has(item.id))
      if (first < 0) return page
      const next = page.items.slice()
      for (let index = first; index < next.length; index += 1) {
        const item = next[index]
        const update = updates.get(item.id)
        if (update) {
          next[index] = new GoodsItem({
            id: item.id,
            position: item.position,
            itemCode: update.itemCode,
            hsCode: update.hsCode,
            description: update.description,
          })
        }
      }
      return { ...page, items: next }
    })

    this.invalidateCatalog(shipmentId)
    this.publishGoodsChange(shipmentId, 'updated')
  }

  applyCatalogImport(shipmentId: string, declaration: CustomsDeclaration): void {
    this.advanceEpoch(shipmentId)
    this.cache.set(this.declarationKey(shipmentId), declaration)
    this.invalidateLists(shipmentId)
  }

  invalidateCatalog(shipmentId: string): void {
    const prefix = this.catalogPrefix(shipmentId)
    this.cache.clear((key) => key.startsWith(prefix))
  }

  invalidateLists(shipmentId: string): void {
    this.advanceEpoch(shipmentId)
    const itemsPrefix = this.goodsItemsPrefix(shipmentId)
    const catalogPrefix = this.catalogPrefix(shipmentId)
    this.cache.clear((key) => key.startsWith(itemsPrefix) || key.startsWith(catalogPrefix))
    this.publishGoodsChange(shipmentId, 'goods-invalidated')
  }

  invalidateShipment(shipmentId: string): void {
    this.advanceEpoch(shipmentId)
    const declKey = this.declarationKey(shipmentId)
    const itemsPrefix = this.goodsItemsPrefix(shipmentId)
    const catalogPrefix = this.catalogPrefix(shipmentId)
    this.cache.clear((key) => key === declKey || key.startsWith(itemsPrefix) || key.startsWith(catalogPrefix))
    this.publishGoodsChange(shipmentId, 'shipment-invalidated')
  }
}
