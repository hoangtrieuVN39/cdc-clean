import type { Clock } from '@/lib/infrastructure/clock'
import { EventEmitter } from '@/lib/infrastructure/event-emitter'
import { ReadCache, type CacheLoad, type ReadPolicy } from '@/lib/infrastructure/read-cache'

import type {
  CustomsDeclarationEvent,
  CustomsDeclarationEventListener,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsItemPage,
  GoodsItemPageRequest,
} from '../../application'
import { CustomsDeclaration } from '../../domain'

/** A read result answers the next reads for this long; the catalogue changes rarely but is searched often. */
const DECLARATION_POLICY: ReadPolicy = { freshMs: 60_000 }
const GOODS_ITEMS_POLICY: ReadPolicy = { freshMs: 60_000 }
const CATALOG_POLICY: ReadPolicy = { freshMs: 30_000 }

const ROOT = 'customs-declaration'

/**
 * The customs-declaration slice of the read cache: its keys, how long each read stays fresh, how each
 * write keeps it in step, and which events tell screens to read again. HTTP and mock repositories share
 * it, so both behave the same. A read that left the server before a write never replaces what the
 * write cached (see `ReadCache`).
 */
export class CustomsDeclarationCache {
  private readonly events = new EventEmitter<CustomsDeclarationEvent>()
  /**
   * Declaration id of each shipment read so far. A save answers only with the new revision; with the id
   * it can still be cached after the read entry expired, so the screen sees the save without a new read.
   */
  private readonly declarations = new Map<string, CustomsDeclaration>()

  constructor(
    clock: Clock,
    private readonly store: ReadCache = new ReadCache(clock),
  ) {}

  // --- Keys ---

  /** Every key of one shipment starts with this; the id is encoded so no shipment's prefix covers another's. */
  shipmentPrefix(shipmentId: string): string {
    return `${ROOT}:${encodeURIComponent(shipmentId)}:`
  }

  declarationKey(shipmentId: string): string {
    return `${this.shipmentPrefix(shipmentId)}declaration`
  }

  goodsItemsKey(shipmentId: string, request?: GoodsItemPageRequest): string {
    return `${this.goodsItemsPrefix(shipmentId)}${JSON.stringify([request?.cursor ?? null, request?.limit ?? null])}`
  }

  catalogKey(shipmentId: string, request?: GoodsCatalogPageRequest): string {
    return `${this.catalogPrefix(shipmentId)}${JSON.stringify([request?.q ?? null, request?.cursor ?? null, request?.limit ?? null])}`
  }

  private goodsItemsPrefix(shipmentId: string): string {
    return `${this.shipmentPrefix(shipmentId)}goods-items:`
  }

  private catalogPrefix(shipmentId: string): string {
    return `${this.shipmentPrefix(shipmentId)}goods-catalog:`
  }

  // --- Reads ---

  readDeclaration(shipmentId: string, load: CacheLoad<CustomsDeclaration>, signal?: AbortSignal): Promise<CustomsDeclaration> {
    const remember: CacheLoad<CustomsDeclaration> = async (loadSignal) => {
      const previous = this.declarations.get(shipmentId)
      const declaration = await load(loadSignal)
      if (!loadSignal.aborted && this.declarations.get(shipmentId) === previous) {
        if (previous?.revision !== declaration.revision || previous.id !== declaration.id) {
          // A newly observed revision cannot lend its authority to a cached page from before it.
          this.store.clear(this.goodsItemsPrefix(shipmentId))
          this.store.clear(this.catalogPrefix(shipmentId))
        }
        this.declarations.set(shipmentId, declaration)
      }
      return declaration
    }
    return this.store.read(this.declarationKey(shipmentId), remember, DECLARATION_POLICY, signal)
  }

  readGoodsItems(
    shipmentId: string,
    request: GoodsItemPageRequest | undefined,
    load: CacheLoad<GoodsItemPage>,
    signal?: AbortSignal,
  ): Promise<GoodsItemPage> {
    return this.store.read(this.goodsItemsKey(shipmentId, request), load, GOODS_ITEMS_POLICY, signal)
  }

  readCatalog(
    shipmentId: string,
    request: GoodsCatalogPageRequest | undefined,
    load: CacheLoad<GoodsCatalogPage>,
    signal?: AbortSignal,
  ): Promise<GoodsCatalogPage> {
    return this.store.read(this.catalogKey(shipmentId, request), load, CATALOG_POLICY, signal)
  }

  // --- Writes ---

  /** An ACK proves the revision, not that the old pages or their cursors belong to it. */
  applyGoodsItemsUpdate(shipmentId: string, expectedRevision: string, revision: string): void {
    const current = this.declarations.get(shipmentId)
    if (current && current.revision !== expectedRevision) return
    if (!current) this.store.clear(this.declarationKey(shipmentId))
    else {
      const declaration = new CustomsDeclaration({ id: current.id, shipmentId, revision })
      this.declarations.set(shipmentId, declaration)
      this.store.set(this.declarationKey(shipmentId), declaration, DECLARATION_POLICY)
    }
    this.store.clear(this.goodsItemsPrefix(shipmentId))
    this.store.clear(this.catalogPrefix(shipmentId))
    this.emit(shipmentId, ['DECLARATION_UPDATED', 'GOODS_ITEMS_UPDATED', 'CATALOG_INVALIDATED'])
  }

  /**
   * Caches the declaration an import returned; the goods list and catalogue must be read again.
   * An import that added nothing and left the revision where the caller sent it changed nothing on
   * Platform: the cache is left alone and nobody is told, so a late answer like that cannot overwrite
   * what a newer write cached.
   */
  applyCatalogImport(
    shipmentId: string,
    declaration: CustomsDeclaration,
    { added, expectedRevision }: { added: number; expectedRevision: string },
  ): void {
    if (added === 0 && declaration.revision === expectedRevision) return
    const current = this.declarations.get(shipmentId)
    if (current && (current.revision !== expectedRevision || current.id !== declaration.id)) return
    this.declarations.set(shipmentId, declaration)
    this.store.set(this.declarationKey(shipmentId), declaration, DECLARATION_POLICY)
    this.store.clear(this.goodsItemsPrefix(shipmentId))
    this.store.clear(this.catalogPrefix(shipmentId))
    this.emit(shipmentId, ['DECLARATION_UPDATED', 'GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED'])
  }

  /** Nothing cached for the shipment can be trusted any more: screens showing it read it again. */
  invalidateShipment(shipmentId: string): void {
    this.store.clear(this.shipmentPrefix(shipmentId))
    this.emit(shipmentId, ['DECLARATION_UPDATED', 'GOODS_ITEMS_INVALIDATED', 'CATALOG_INVALIDATED'])
  }

  /** The cached catalogue pages are dropped, so the next read goes to the source; screens showing it read again. */
  invalidateCatalog(shipmentId: string): void {
    this.store.clear(this.catalogPrefix(shipmentId))
    this.emit(shipmentId, ['CATALOG_INVALIDATED'])
  }

  // --- Events ---

  subscribe(shipmentId: string, listener: CustomsDeclarationEventListener): () => void {
    return this.events.subscribe(shipmentId, listener)
  }

  private emit(shipmentId: string, events: readonly CustomsDeclarationEvent[]): void {
    for (const event of events) this.events.emit(shipmentId, event)
  }
}
