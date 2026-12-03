import type { CursorQueryDescriptor, QueryDescriptor } from '@/lib/query'

import type { CustomsDeclaration } from '../../domain'
import type {
  GoodsItemPage,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../dto/customs-declaration.dto'
import type { CustomsDeclarationQueries } from '../ports/customs-declaration-queries.port'
import type { CustomsDeclarationRepository } from '../ports/customs-declaration.repository'

const PAGE_SIZE = 50

export class CustomsDeclarationService {
  constructor(
    private readonly repository: Pick<CustomsDeclarationRepository, 'updateGoodsItems'>,
    private readonly queries: Pick<CustomsDeclarationQueries, 'declaration' | 'goodsItems'>,
  ) { }

  declarationQuery(shipmentId: string): QueryDescriptor<CustomsDeclaration> {
    return this.queries.declaration(shipmentId)
  }

  goodsItemsQuery(shipmentId: string): CursorQueryDescriptor<GoodsItemPage> {
    return this.queries.goodsItems(shipmentId, PAGE_SIZE)
  }

  /** On success the cached declaration and rows already show the change. */
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
    signal?: AbortSignal,
  ): Promise<UpdateGoodsItemsResponse> {
    return this.repository.updateGoodsItems(shipmentId, request, signal)
  }
}
