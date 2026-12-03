import { InMemoryCacheManager, type CacheManager } from '@/lib/infrastructure/cache-manager'
import type { PlatformApiClient, PlatformApiResult } from '@/lib/infrastructure/platform-api'

import type {
  CustomsDeclarationRepository,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogRepository,
  GoodsImportRequest,
  GoodsImportResponse,
  GoodsItemPage,
  GoodsItemPageRequest,
  GoodsItemsChange,
  ReadOptions,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../../application'
import {
  CustomsDeclaration,
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationNotFoundError,
  CustomsDeclarationUnavailableError,
  CustomsDeclarationValidationError,
} from '../../domain'
import { CustomsDeclarationCacheStore } from '../cache/customs-declaration-cache.store'
import { toCustomsDeclarationError } from '../platform/customs-declaration-error.mapper'
import { toCustomsDeclaration, toGoodsItemPage, toUpdateGoodsItemsResponse } from '../platform/customs-declaration.mapper'
import { parseCustomsDeclaration, parseGoodsItemPage, parseUpdateGoodsItemsResponse } from '../platform/customs-declaration.parser'
import { toGoodsCatalogPage, toGoodsImportResponse } from '../platform/goods-catalog.mapper'
import { parseGoodsCatalogPage, parseGoodsImportResponse } from '../platform/goods-catalog.parser'

const declarationPath = (shipmentId: string): string =>
  `/api/v1/shipments/${encodeURIComponent(shipmentId)}/customs-declaration`

/**
 * Runs one Platform call and maps its parsed body to the domain. A transport or parse failure becomes
 * the matching domain error; a body the domain then rejects is reported as unreadable, not retryable,
 * instead of being mistaken for a network failure.
 */
async function callPlatform<R, T>(
  shipmentId: string,
  request: () => Promise<PlatformApiResult<R>>,
  map: (data: R) => T,
): Promise<T> {
  let result: PlatformApiResult<R>
  try {
    result = await request()
  } catch (error) {
    throw toCustomsDeclarationError(error, shipmentId)
  }
  try {
    return map(result.data)
  } catch (error) {
    throw new CustomsDeclarationUnavailableError('Platform sent data the app cannot read', false, { cause: error })
  }
}

/** Platform answered and refused the write, so nothing changed on its side. */
function isRefusedWrite(error: unknown): boolean {
  return (
    error instanceof CustomsDeclarationValidationError ||
    error instanceof CustomsDeclarationNotFoundError ||
    error instanceof CustomsDeclarationGoodsLimitExceededError
  )
}

/**
 * REPOSITORY (SSOT): Platform `shipment-customs` endpoints backed by `CustomsDeclarationCacheStore`.
 * - Snapshots & subscriptions delegate to `store`.
 * - Reads support `cache-first` (default; answers from a cached copy younger than a minute) or
 *   `network-only` (explicit reload); a read that a write overtook returns its data but leaves the
 *   cache to the write.
 * - The catalogue is cached by `store`, stale-while-revalidate.
 * - Writes write-through updated entities/rows to `store` and invalidate stale caches; a write whose
 *   outcome is unknown drops the shipment's cache.
 */
export class HttpCustomsDeclarationRepository implements CustomsDeclarationRepository, GoodsCatalogRepository {
  private readonly store: CustomsDeclarationCacheStore

  constructor(
    private readonly client: PlatformApiClient,
    cache: CacheManager = new InMemoryCacheManager(),
  ) {
    this.store = new CustomsDeclarationCacheStore(cache)
  }

  // --- Snapshots & Subscriptions ---

  getCachedDeclaration(shipmentId: string): CustomsDeclaration | null {
    return this.store.getDeclaration(shipmentId)
  }

  subscribeDeclaration(shipmentId: string, listener: () => void): () => void {
    return this.store.subscribeDeclaration(shipmentId, listener)
  }

  getCachedGoodsItems(shipmentId: string, request?: GoodsItemPageRequest): GoodsItemPage | null {
    return this.store.getGoodsItems(shipmentId, request)
  }

  subscribeGoodsItems(shipmentId: string, listener: (change: GoodsItemsChange) => void): () => void {
    return this.store.subscribeGoodsItems(shipmentId, listener)
  }

  // --- Reads ---

  async getDeclaration(shipmentId: string, { policy, signal }: ReadOptions = {}): Promise<CustomsDeclaration> {
    signal?.throwIfAborted()
    if (policy !== 'network-only') {
      const cached = this.store.getFreshDeclaration(shipmentId)
      if (cached) return cached
    }

    const readEpoch = this.store.epoch(shipmentId)

    const declaration = await callPlatform(
      shipmentId,
      () => this.client.get(declarationPath(shipmentId), { signal, transform: parseCustomsDeclaration }),
      toCustomsDeclaration,
    )

    signal?.throwIfAborted()

    this.store.setDeclaration(shipmentId, declaration, readEpoch)
    return this.store.getDeclaration(shipmentId) ?? declaration
  }

  /** One page of `GET .../goods`; pass the returned `nextCursor` back as `request.cursor` for the next one. */
  async listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, { policy, signal }: ReadOptions = {}): Promise<GoodsItemPage> {
    signal?.throwIfAborted()

    if (policy !== 'network-only') {
      const cached = this.store.getFreshGoodsItems(shipmentId, request)
      if (cached) return cached
    }

    const readEpoch = this.store.epoch(shipmentId)

    const page = await callPlatform(
      shipmentId,
      () =>
        this.client.get(`${declarationPath(shipmentId)}/goods`, {
          query: { cursor: request?.cursor, limit: request?.limit },
          signal,
          transform: parseGoodsItemPage,
        }),
      toGoodsItemPage,
    )

    signal?.throwIfAborted()

    this.store.setGoodsItems(shipmentId, request, page, readEpoch)
    return this.store.getGoodsItems(shipmentId, request) ?? page
  }

  async listGoodsCatalog(shipmentId: string, request?: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage> {
    signal?.throwIfAborted()
    return this.store.readCatalog(shipmentId, request, ({ background }) =>
      callPlatform(
        shipmentId,
        () =>
          this.client.get(`${declarationPath(shipmentId)}/goods-catalog`, {
            query: { q: request?.q, cursor: request?.cursor, limit: request?.limit },
            signal: background ? undefined : signal,
            transform: parseGoodsCatalogPage,
          }),
        toGoodsCatalogPage,
      ),
    )
  }

  // --- Writes ---

  async importGoodsFromCatalog(shipmentId: string, request: GoodsImportRequest, signal?: AbortSignal): Promise<GoodsImportResponse> {
    const response = await this.write(shipmentId, () =>
      callPlatform(
        shipmentId,
        () =>
          this.client.post(`${declarationPath(shipmentId)}/goods/from-catalog`, {
            body: {
              expectedRevision: request.expectedRevision,
              catalogItemIds: request.catalogItemIds,
              position: request.position,
            },
            signal,
            transform: parseGoodsImportResponse,
          }),
        toGoodsImportResponse,
      ),
    )
    this.store.applyCatalogImport(shipmentId, response.customsDeclaration)
    return response
  }

  async updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
    signal?: AbortSignal,
  ): Promise<UpdateGoodsItemsResponse> {
    const response = await this.write(shipmentId, () =>
      callPlatform(
        shipmentId,
        () =>
          this.client.put(`${declarationPath(shipmentId)}/goods`, {
            body: {
              expectedRevision: request.expectedRevision,
              items: request.items,
            },
            signal,
            transform: parseUpdateGoodsItemsResponse,
          }),
        toUpdateGoodsItemsResponse,
      ),
    )
    this.store.applyGoodsItemsUpdate(shipmentId, response.revision, request.items)
    return response
  }

  /**
   * Sends a write. Unless Platform definitely refused it, the cached shipment can no longer be trusted:
   * a revision conflict proves it stale, and a timeout, network failure, 5xx or abort may hide a write
   * that was applied. Those failures drop it, so the next read refetches.
   */
  private async write<T>(shipmentId: string, send: () => Promise<T>): Promise<T> {
    try {
      return await send()
    } catch (error) {
      if (!isRefusedWrite(error)) this.store.invalidateShipment(shipmentId)
      throw error
    }
  }
}
