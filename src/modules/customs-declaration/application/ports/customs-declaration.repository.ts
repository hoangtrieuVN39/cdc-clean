import type {CustomsDeclarationEventListener} from './customs-declaration-events.port';
import type {
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemsRequest,
} from '../dto/customs-declaration.dto';

export interface CustomsDeclarationRepository {
  listGoodsItems(
    shipmentId: string,
    request?: GoodsItemPageRequest,
    signal?: AbortSignal,
  ): Promise<GoodsItemPage>;
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
  ): Promise<void>;
  refreshGoodsItems(shipmentId: string): void;
  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void;
}
