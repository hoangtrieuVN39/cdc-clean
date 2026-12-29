import type {
  PlatformApiClient,
  PlatformApiResult,
} from '@/lib/infrastructure/platform-api';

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
} from '../../application';
import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationUnavailableError,
} from '../../domain';
import {toCustomsDeclarationError} from '../platform/customs-declaration-error.mapper';
import {toGoodsItemPage} from '../platform/customs-declaration.mapper';
import {
  parseGoodsItemPage,
  parseRevision,
} from '../platform/customs-declaration.parser';
import {
  toGoodsCatalogPage,
  toGoodsImportResponse,
} from '../platform/goods-catalog.mapper';
import {
  parseGoodsCatalogPage,
  parseGoodsImportResponse,
} from '../platform/goods-catalog.parser';
import {CustomsDeclarationCache} from '../cache/customs-declaration.cache';

const declarationPath = (shipmentId: string): string =>
  `/api/v1/shipments/${encodeURIComponent(shipmentId)}/customs-declaration`;

async function callPlatform<TDto, TResult>(
  shipmentId: string,
  request: () => Promise<PlatformApiResult<TDto>>,
  map: (data: TDto) => TResult,
): Promise<TResult> {
  let apiResult: PlatformApiResult<TDto>;

  try {
    apiResult = await request();
  } catch (error) {
    throw toCustomsDeclarationError(error, shipmentId);
  }

  try {
    return map(apiResult.data);
  } catch (error) {
    throw new CustomsDeclarationUnavailableError(
      'Platform sent data the app cannot read',
      false,
      {cause: error},
    );
  }
}

/** REPOSITORY: Platform `shipment-customs` endpoints. */
export class HttpCustomsDeclarationRepository
  implements CustomsDeclarationRepository, GoodsCatalogRepository
{
  // Latest known revision per shipment; every write sends it.
  // No entry means the rows on screen are outdated, so they must be read again before a save.
  private readonly revisions = new Map<string, string>();

  constructor(
    private readonly client: PlatformApiClient,
    private readonly cache = new CustomsDeclarationCache(),
  ) {}

  listGoodsItems(
    shipmentId: string,
    request?: GoodsItemPageRequest,
    signal?: AbortSignal,
  ): Promise<GoodsItemPage> {
    return this.cache.readGoodsItems(
      shipmentId,
      request,
      async loadSignal => {
        // Revision first: a change between the two reads then causes a conflict, never a silent overwrite.
        if (!request?.cursor) {
          await this.readRevision(shipmentId, loadSignal);
        }

        return callPlatform(
          shipmentId,
          () =>
            this.client.get(`${declarationPath(shipmentId)}/goods`, {
              query: {cursor: request?.cursor, limit: request?.limit},
              signal: loadSignal,
              transform: parseGoodsItemPage,
            }),
          toGoodsItemPage,
        );
      },
      signal,
    );
  }

  listGoodsCatalog(
    shipmentId: string,
    request?: GoodsCatalogPageRequest,
    signal?: AbortSignal,
  ): Promise<GoodsCatalogPage> {
    return this.cache.readCatalog(
      shipmentId,
      request,
      loadSignal =>
        callPlatform(
          shipmentId,
          () =>
            this.client.get(`${declarationPath(shipmentId)}/goods-catalog`, {
              query: {
                q: request?.q,
                cursor: request?.cursor,
                limit: request?.limit,
              },
              signal: loadSignal,
              transform: parseGoodsCatalogPage,
            }),
          toGoodsCatalogPage,
        ),
      signal,
    );
  }

  async importGoodsFromCatalog(
    shipmentId: string,
    request: GoodsImportRequest,
    signal?: AbortSignal,
  ): Promise<GoodsImportResponse> {
    try {
      const expectedRevision =
        this.revisions.get(shipmentId) ??
        (await this.readRevision(shipmentId, signal));

      return await callPlatform(
        shipmentId,
        () =>
          this.client.post(
            `${declarationPath(shipmentId)}/goods/from-catalog`,
            {
              body: {
                expectedRevision,
                catalogItemIds: request.catalogItemIds,
                position: request.position,
              },
              signal,
              transform: parseGoodsImportResponse,
            },
          ),
        dto => {
          this.revisions.set(shipmentId, dto.revision);

          return toGoodsImportResponse(dto);
        },
      );
    } catch (error) {
      if (error instanceof CustomsDeclarationRevisionConflictError) {
        this.revisions.delete(shipmentId);
      }

      throw error;
    } finally {
      // Platform may have added rows even when its answer was lost, and a retry then reports `added: 0`.
      this.cache.invalidateDeclaration(shipmentId);
    }
  }

  async updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
  ): Promise<void> {
    try {
      const expectedRevision = this.revisions.get(shipmentId);
      if (expectedRevision === undefined) {
        throw new CustomsDeclarationRevisionConflictError();
      }

      const {revision} = await callPlatform(
        shipmentId,
        () =>
          this.client.put(`${declarationPath(shipmentId)}/goods`, {
            body: {expectedRevision, items: request.items},
            // The user may close the tab at any moment during a save.
            keepalive: true,
            transform: parseRevision,
          }),
        dto => dto,
      );

      this.revisions.set(shipmentId, revision);
    } catch (error) {
      if (error instanceof CustomsDeclarationRevisionConflictError) {
        this.revisions.delete(shipmentId);
        this.cache.invalidateDeclaration(shipmentId);
      }

      throw error;
    }

    this.cache.updateGoodsItems(shipmentId, request.items);
  }

  refreshGoodsCatalog(shipmentId: string): void {
    this.cache.invalidateCatalog(shipmentId);
  }

  refreshGoodsItems(shipmentId: string): void {
    this.cache.invalidateGoods(shipmentId);
  }

  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void {
    return this.cache.subscribe(shipmentId, listener);
  }

  private async readRevision(
    shipmentId: string,
    signal?: AbortSignal,
  ): Promise<string> {
    const revisionBefore = this.revisions.get(shipmentId);

    const {revision} = await callPlatform(
      shipmentId,
      () =>
        this.client.get(declarationPath(shipmentId), {
          signal,
          transform: parseRevision,
        }),
      dto => dto,
    );

    // A write that finished meanwhile knows better than this answer.
    if (this.revisions.get(shipmentId) === revisionBefore) {
      this.revisions.set(shipmentId, revision);
    }

    return revision;
  }
}
