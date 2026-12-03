import type { CursorQueryDescriptor } from '@/lib/query'

import type { GoodsCatalogPage } from '../dto/goods-catalog.dto'
import type { CustomsDeclarationQueries, GoodsCatalogQuery } from '../ports/customs-declaration-queries.port'

export class GoodsCatalogService {
  constructor(private readonly queries: Pick<CustomsDeclarationQueries, 'catalog'>) {}

  catalogQuery(shipmentId: string, query: GoodsCatalogQuery): CursorQueryDescriptor<GoodsCatalogPage> {
    return this.queries.catalog(shipmentId, query)
  }
}
