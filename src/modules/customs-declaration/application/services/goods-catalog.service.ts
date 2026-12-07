import type { GoodsCatalogPage, GoodsCatalogPageRequest } from '../dto/goods-catalog.dto'
import type { CustomsDeclarationEventListener } from '../ports/customs-declaration-events.port'
import type { GoodsCatalogRepository } from '../ports/goods-catalog.repository'

/** The import dialog's catalogue search. Screens subscribe to learn when to read again. */
export class GoodsCatalogService {
  constructor(private readonly repository: Pick<GoodsCatalogRepository, 'listGoodsCatalog' | 'refreshGoodsCatalog' | 'subscribe'>) { }

  /** One page of the catalogue; blank search text lists everything, so it shares that page's cache. */
  listCatalog(shipmentId: string, query: GoodsCatalogPageRequest, signal?: AbortSignal): Promise<GoodsCatalogPage> {
    const q = query.q?.trim() || undefined
    return this.repository.listGoodsCatalog(shipmentId, { q, cursor: query.cursor, limit: query.limit }, signal)
  }

  /** The user asked for the catalogue again: the next read reaches Platform, and subscribers read it. */
  refresh(shipmentId: string): void {
    this.repository.refreshGoodsCatalog(shipmentId)
  }

  subscribe(shipmentId: string, listener: CustomsDeclarationEventListener): () => void {
    return this.repository.subscribe(shipmentId, listener)
  }
}
