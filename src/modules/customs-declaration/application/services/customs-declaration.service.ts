import type {
    UpdateGoodsItemsRequest,
    UpdateGoodsItemsResponse,
} from '../dto/customs-declaration.dto'
import type { CustomsDeclarationRepository } from '../ports/customs-declaration.repository'
import { GoodsItemsReadSession, type GoodsItemsReader } from './goods-items-read-session'

export class CustomsDeclarationService {
    constructor(private readonly repository: CustomsDeclarationRepository) { }

    openGoodsItems(shipmentId: string, pageSize: number): GoodsItemsReader {
        return new GoodsItemsReadSession(this.repository, shipmentId, pageSize)
    }

    updateGoodsItems(
        shipmentId: string,
        request: UpdateGoodsItemsRequest,
        signal?: AbortSignal,
    ): Promise<UpdateGoodsItemsResponse> {
        return this.repository.updateGoodsItems(shipmentId, request, signal)
    }
}
