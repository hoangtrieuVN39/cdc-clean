import type {CustomsDeclarationEventListener} from './customs-declaration-events.port';
import type {
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsImportRequest,
  GoodsImportResponse,
} from '../dto/goods-catalog.dto';

export interface GoodsCatalogRepository {
  listGoodsCatalog(
    shipmentId: string,
    request?: GoodsCatalogPageRequest,
    signal?: AbortSignal,
  ): Promise<GoodsCatalogPage>;
  importGoodsFromCatalog(
    shipmentId: string,
    request: GoodsImportRequest,
    signal?: AbortSignal,
  ): Promise<GoodsImportResponse>;
  refreshGoodsCatalog(shipmentId: string): void;
  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void;
}
