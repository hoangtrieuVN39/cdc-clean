import type { CursorQueryDescriptor, QueryDescriptor } from '@/lib/query'

import type { CustomsDeclaration } from '../../domain'
import type { GoodsItemPage } from '../dto/customs-declaration.dto'
import type { GoodsCatalogPage } from '../dto/goods-catalog.dto'

export interface GoodsCatalogQuery {
  q?: string
  limit: number
}

/** The reads the UI subscribes to. Writes go through the repositories, which keep this cache in step. */
export interface CustomsDeclarationQueries {
  declaration(shipmentId: string): QueryDescriptor<CustomsDeclaration>
  goodsItems(shipmentId: string, pageSize: number): CursorQueryDescriptor<GoodsItemPage>
  catalog(shipmentId: string, query: GoodsCatalogQuery): CursorQueryDescriptor<GoodsCatalogPage>
}
