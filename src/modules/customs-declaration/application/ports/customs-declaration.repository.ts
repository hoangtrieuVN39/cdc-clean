import type { CustomsDeclaration } from '../../domain'
import type {
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../dto/customs-declaration.dto'
import type { CustomsDeclarationEventSource } from './customs-declaration-events.port'

/**
 * Reads may be answered from the repository's cache. Writes keep that cache in step and tell
 * subscribers what changed, so screens re-run their reads instead of patching their own copies.
 */
export interface CustomsDeclarationRepository extends CustomsDeclarationEventSource {
  getDeclaration(shipmentId: string, signal?: AbortSignal): Promise<CustomsDeclaration>
  listGoodsItems(shipmentId: string, request?: GoodsItemPageRequest, signal?: AbortSignal): Promise<GoodsItemPage>
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
    signal?: AbortSignal,
  ): Promise<UpdateGoodsItemsResponse>
}
