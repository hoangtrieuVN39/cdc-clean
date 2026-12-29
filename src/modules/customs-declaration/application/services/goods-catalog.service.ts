import type {
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
} from '../dto/goods-catalog.dto';
import type {CustomsDeclarationEventListener} from '../ports/customs-declaration-events.port';
import type {GoodsCatalogRepository} from '../ports/goods-catalog.repository';

const PAGE_SIZE = 50;

/** Reads and refreshes the catalogue used by the import dialog. */
export class GoodsCatalogService {
  constructor(
    private readonly repository: Pick<
      GoodsCatalogRepository,
      'listGoodsCatalog' | 'refreshGoodsCatalog' | 'subscribe'
    >,
  ) {}

  /** Loads one catalogue page without the items the declaration already has, so a page may come back short or empty. */
  async listCatalog(
    shipmentId: string,
    query: Omit<GoodsCatalogPageRequest, 'limit'>,
    signal?: AbortSignal,
  ): Promise<GoodsCatalogPage> {
    const page = await this.repository.listGoodsCatalog(
      shipmentId,
      {q: query.q || undefined, cursor: query.cursor, limit: PAGE_SIZE},
      signal,
    );

    return {...page, items: page.items.filter(item => !item.inDeclaration)};
  }

  /** Invalidates cached catalogue pages for a shipment. */
  refresh(shipmentId: string): void {
    this.repository.refreshGoodsCatalog(shipmentId);
  }

  /** Subscribes to catalogue cache changes for one shipment. */
  subscribe(
    shipmentId: string,
    listener: CustomsDeclarationEventListener,
  ): () => void {
    return this.repository.subscribe(shipmentId, listener);
  }
}
