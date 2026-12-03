import { cursorPaging } from '@/lib/infrastructure/query-client'
import type { CursorQueryDescriptor, QueryDescriptor } from '@/lib/query'

import type {
  CustomsDeclarationQueries,
  CustomsDeclarationRepository,
  GoodsCatalogPage,
  GoodsCatalogQuery,
  GoodsCatalogRepository,
  GoodsItemPage,
} from '../../application'
import type { CustomsDeclaration } from '../../domain'
import type { CustomsDeclarationCache } from './customs-declaration.cache'

/** The catalogue changes rarely: served from cache for 30s, kept for 5 min once no screen shows it. */
const CATALOG_STALE_TIME_MS = 30_000
const CATALOG_GC_TIME_MS = 5 * 60_000

type Reader = Pick<CustomsDeclarationRepository, 'getDeclaration' | 'listGoodsItems'> &
  Pick<GoodsCatalogRepository, 'listGoodsCatalog'>

/** Query options for the customs-declaration reads, keyed by `CustomsDeclarationCache`. */
export class CustomsDeclarationQueryOptions implements CustomsDeclarationQueries {
  constructor(
    private readonly reader: Reader,
    private readonly cache: CustomsDeclarationCache,
  ) {}

  declaration(shipmentId: string): QueryDescriptor<CustomsDeclaration> {
    return {
      queryKey: this.cache.declarationKey(shipmentId),
      queryFn: ({ signal }) => this.reader.getDeclaration(shipmentId, signal),
    }
  }

  goodsItems(shipmentId: string, pageSize: number): CursorQueryDescriptor<GoodsItemPage> {
    return {
      queryKey: this.cache.goodsItemsKey(shipmentId, pageSize),
      queryFn: ({ signal, pageParam }) => this.reader.listGoodsItems(shipmentId, { cursor: pageParam, limit: pageSize }, signal),
      ...cursorPaging<GoodsItemPage>(),
    }
  }

  catalog(shipmentId: string, query: GoodsCatalogQuery): CursorQueryDescriptor<GoodsCatalogPage> {
    const q = query.q?.trim() || undefined
    return {
      queryKey: this.cache.catalogKey(shipmentId, { q, limit: query.limit }),
      queryFn: ({ signal, pageParam }) =>
        this.reader.listGoodsCatalog(shipmentId, { q, cursor: pageParam, limit: query.limit }, signal),
      ...cursorPaging<GoodsCatalogPage>(),
      staleTime: CATALOG_STALE_TIME_MS,
      gcTime: CATALOG_GC_TIME_MS,
    }
  }
}
