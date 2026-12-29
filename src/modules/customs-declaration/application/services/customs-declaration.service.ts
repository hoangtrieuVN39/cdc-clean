import type {
  GoodsItemPage,
  UpdateGoodsItemsRequest,
} from '../dto/customs-declaration.dto';
import type {CustomsDeclarationEventListener} from '../ports/customs-declaration-events.port';
import type {CustomsDeclarationRepository} from '../ports/customs-declaration.repository';

const PAGE_SIZE = 50;

/** Reads and updates goods rows for one shipment. */
export class CustomsDeclarationService {
  constructor(
    private readonly repository: Pick<
      CustomsDeclarationRepository,
      'listGoodsItems' | 'updateGoodsItems' | 'refreshGoodsItems' | 'subscribe'
    >,
  ) {}

  /** Loads one page of goods rows using the service page size. */
  listGoodsItems(
    shipmentId: string,
    cursor: string | undefined,
    signal?: AbortSignal,
  ): Promise<GoodsItemPage> {
    return this.repository.listGoodsItems(
      shipmentId,
      {cursor, limit: PAGE_SIZE},
      signal,
    );
  }

  /** Persists edited goods rows and updates the feature cache on success. */
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
  ): Promise<void> {
    return this.repository.updateGoodsItems(shipmentId, request);
  }

  /** Invalidates cached goods pages for a shipment. */
  refreshGoodsItems(shipmentId: string): void {
    this.repository.refreshGoodsItems(shipmentId);
  }

  /** Subscribes to cache changes for one shipment. */
  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void {
    return this.repository.subscribe(shipmentId, listener);
  }
}
