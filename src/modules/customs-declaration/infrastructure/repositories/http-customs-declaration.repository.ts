import type { PlatformApiClient, PlatformApiResult } from '@/lib/infrastructure/platform-api'

import type {
  CustomsDeclarationEventListener,
  CustomsDeclarationRepository,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogRepository,
  GoodsImportRequest,
  GoodsImportResponse,
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../../application'
import {
  type CustomsDeclaration,
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationNotFoundError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationUnavailableError,
  CustomsDeclarationValidationError,
} from '../../domain'
import type { CustomsDeclarationCache } from '../cache/customs-declaration.cache'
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
 * REPOSITORY: Platform `shipment-customs` endpoints.
 * - Reads go through `cache`: a fresh result answers at once, and callers of the same read share one call.
 * - Writes keep `cache` in step: a success writes the result through, and a failure that Platform did
 *   not clearly refuse invalidates the shipment, since the write may have been applied. Either way the
 *   cache tells subscribers what changed.
 */
export class HttpCustomsDeclarationRepository implements CustomsDeclarationRepository, GoodsCatalogRepository {
  constructor(
    private readonly client: PlatformApiClient,
    private readonly cache: CustomsDeclarationCache,
  ) {}

  // --- Reads (answered from the cache while fresh) ---

  getDeclaration(shipmentId: string, signal?: AbortSignal): Promise<CustomsDeclaration> {
    return this.cache.readDeclaration(
      shipmentId,
      (loadSignal) => this.fetchDeclaration(shipmentId, loadSignal),
      signal,
    )
  }

  private fetchDeclaration(shipmentId: string, signal?: AbortSignal): Promise<CustomsDeclaration> {
    return callPlatform(
      shipmentId,
      () => this.client.get(declarationPath(shipmentId), { signal, transform: parseCustomsDeclaration }),
      toCustomsDeclaration,
    )
  }

  /** One page of `GET .../goods`; pass the returned `nextCursor` back as `request.cursor` for the next one. */
  listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, signal?: AbortSignal): Promise<GoodsItemPage> {
    return this.cache.readGoodsItems(
      shipmentId,
      request,
      (loadSignal) =>
        callPlatform(
          shipmentId,
          () =>
            this.client.get(`${declarationPath(shipmentId)}/goods`, {
              query: { cursor: request?.cursor, limit: request?.limit },
              signal: loadSignal,
              transform: parseGoodsItemPage,
            }),
          toGoodsItemPage,
        ),
      signal,
    )
  }

  listGoodsCatalog(shipmentId: string, request?: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage> {
    return this.cache.readCatalog(
      shipmentId,
      request,
      (loadSignal) =>
        callPlatform(
          shipmentId,
          () =>
            this.client.get(`${declarationPath(shipmentId)}/goods-catalog`, {
              query: { q: request?.q, cursor: request?.cursor, limit: request?.limit },
              signal: loadSignal,
              transform: parseGoodsCatalogPage,
            }),
          toGoodsCatalogPage,
        ),
      signal,
    )
  }

  refreshGoodsCatalog(shipmentId: string): void {
    this.cache.invalidateCatalog(shipmentId)
  }

  subscribe(shipmentId: string, listener: CustomsDeclarationEventListener): () => void {
    return this.cache.subscribe(shipmentId, listener)
  }

  // --- Writes ---

  async importGoodsFromCatalog(shipmentId: string, request: GoodsImportRequest, signal?: AbortSignal): Promise<GoodsImportResponse> {
    const response = await this.write(shipmentId, async () => {
      // Catalog choices were made at a particular revision. Check it without the local read cache;
      // the POST still needs the atomic guard because a remote edit can race this GET.
      const current = await this.fetchDeclaration(shipmentId, signal)
      if (current.revision !== request.expectedRevision) throw new CustomsDeclarationRevisionConflictError()
      return callPlatform(
        shipmentId,
        () => this.client.post(`${declarationPath(shipmentId)}/goods/from-catalog`,
          {
            body: {
              expectedRevision: request.expectedRevision,
              catalogItemIds: request.catalogItemIds,
              position: request.position,
            },
            signal,
            transform: parseGoodsImportResponse,
          }),
        toGoodsImportResponse,
      )
    })
    this.cache.applyCatalogImport(shipmentId, response.customsDeclaration, {
      added: response.added,
      expectedRevision: request.expectedRevision,
    })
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
        () => this.client.put(`${declarationPath(shipmentId)}/goods`,
          {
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
    this.cache.applyGoodsItemsUpdate(shipmentId, request.expectedRevision, response.revision)
    return response
  }

  /**
   * Sends a write. Unless Platform definitely refused it, the cached shipment can no longer be trusted:
   * a revision conflict proves it stale, and a timeout, network failure, 5xx or abort may hide a write
   * that was applied. Those failures invalidate it, so screens showing it refetch.
   */
  private async write<T>(shipmentId: string, send: () => Promise<T>): Promise<T> {
    try {
      return await send()
    } catch (error) {
      if (!isRefusedWrite(error)) this.cache.invalidateShipment(shipmentId)
      throw error
    }
  }
}
