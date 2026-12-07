import type { CustomsDeclaration } from '../../domain'
import type {
  GoodsItemPage,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from '../dto/customs-declaration.dto'
import type { CustomsDeclarationEventListener } from '../ports/customs-declaration-events.port'
import type { CustomsDeclarationRepository } from '../ports/customs-declaration.repository'

const PAGE_SIZE = 50

/** The goods section's reads and saves. Screens subscribe to learn when to read again. */
export class CustomsDeclarationService {
  constructor(
    private readonly repository: Pick<CustomsDeclarationRepository, 'getDeclaration' | 'listGoodsItems' | 'updateGoodsItems' | 'subscribe'>,
  ) {}

  getDeclaration(shipmentId: string, signal?: AbortSignal): Promise<CustomsDeclaration> {
    return this.repository.getDeclaration(shipmentId, signal)
  }

  /** One page of goods rows; start without a cursor and pass each page's `nextCursor` for the next. */
  listGoodsItems(shipmentId: string, cursor: string | undefined, signal?: AbortSignal): Promise<GoodsItemPage> {
    return this.repository.listGoodsItems(shipmentId, { cursor, limit: PAGE_SIZE }, signal)
  }

  /** On success the declaration and rows are already cached with the change, and subscribers are told. */
  updateGoodsItems(
    shipmentId: string,
    request: UpdateGoodsItemsRequest,
    signal?: AbortSignal,
  ): Promise<UpdateGoodsItemsResponse> {
    return this.repository.updateGoodsItems(shipmentId, request, signal)
  }

  subscribe(shipmentId: string, listener: CustomsDeclarationEventListener): () => void {
    return this.repository.subscribe(shipmentId, listener)
  }
}
