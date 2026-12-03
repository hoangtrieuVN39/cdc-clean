import type { CustomsDeclaration } from '../../domain'
import type {
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../dto/customs-declaration.dto'

/** Reads always go to the source; caching is the job of `CustomsDeclarationQueries`. */
export interface CustomsDeclarationRepository {
  getDeclaration(shipmentId: string, signal?: AbortSignal): Promise<CustomsDeclaration>
  listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, signal?: AbortSignal): Promise<GoodsItemPage>
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
    signal?: AbortSignal,
  ): Promise<UpdateGoodsItemsResponse>
}
