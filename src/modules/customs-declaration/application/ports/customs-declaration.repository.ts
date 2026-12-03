import type { CustomsDeclaration } from '../../domain'
import type {
  GoodsItemPage,
  GoodsItemPageRequest,
  ReadOptions,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../dto/customs-declaration.dto'

export type GoodsItemsChange = 'updated' | 'goods-invalidated' | 'shipment-invalidated'

export interface CustomsDeclarationRepository {
  getDeclaration(shipmentId: string, options?: ReadOptions): Promise<CustomsDeclaration>
  getCachedDeclaration(shipmentId: string): CustomsDeclaration | null
  subscribeDeclaration(shipmentId: string, listener: () => void): () => void
  listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, options?: ReadOptions): Promise<GoodsItemPage>
  getCachedGoodsItems(shipmentId: string, request?: GoodsItemPageRequest): GoodsItemPage | null
  subscribeGoodsItems(shipmentId: string, listener: (change: GoodsItemsChange) => void): () => void
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
    signal?: AbortSignal,
  ): Promise<UpdateGoodsItemsResponse>
}
