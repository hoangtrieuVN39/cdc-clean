import type { GoodsCatalogPage, GoodsCatalogPageRequest } from '../dto/goods-catalog.dto'
import type { GoodsCatalogRepository } from '../ports/goods-catalog.repository'

export class GoodsCatalogService {
  constructor(private readonly repository: GoodsCatalogRepository) {}

  listGoodsCatalog(shipmentId: string, request?: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage> {
    return this.repository.listGoodsCatalog(shipmentId, request, signal)
  }
}
