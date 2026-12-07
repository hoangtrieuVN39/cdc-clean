import type {
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsImportRequest,
  GoodsImportResponse,
} from '../dto/goods-catalog.dto'
import type { CustomsDeclarationEventSource } from './customs-declaration-events.port'

/** Catalogue pages may be answered from the repository's cache; an import tells subscribers what changed. */
export interface GoodsCatalogRepository extends CustomsDeclarationEventSource {
  listGoodsCatalog(shipmentId: string, request?: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage>
  /** Forgets the cached catalogue pages, so the next read reaches the source, and tells subscribers (`CATALOG_INVALIDATED`). */
  refreshGoodsCatalog(shipmentId: string): void
  importGoodsFromCatalog(shipmentId: string, request: GoodsImportRequest, signal?: AbortSignal): Promise<GoodsImportResponse>
}
