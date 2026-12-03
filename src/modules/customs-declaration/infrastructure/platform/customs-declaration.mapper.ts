import type { GoodsItemPage, UpdateGoodsItemsResponse } from '../../application'
import { CustomsDeclaration, GoodsItem } from '../../domain'
import { CustomsDeclarationDTO, GoodsItemDTO, GoodsItemPageDTO } from './customs-declaration.dto'

export function toGoodsItem(dto: GoodsItemDTO): GoodsItem {
  return new GoodsItem({
    id: dto.id,
    position: dto.position,
    itemCode: dto.data.itemCode,
    hsCode: dto.data.hsCode,
    description: dto.data.description,
  })
}

export function toGoodsItemPage(dto: GoodsItemPageDTO): GoodsItemPage {
  return {
    items: dto.items.map(toGoodsItem),
    nextCursor: dto.nextCursor,
  }
}

export function toCustomsDeclaration(dto: CustomsDeclarationDTO): CustomsDeclaration {
  return new CustomsDeclaration({
    id: dto.id,
    revision: dto.revision,
    shipmentId: dto.shipmentId,
  })
}

export function toUpdateGoodsItemsResponse(dto: { revision: string }): UpdateGoodsItemsResponse {
  return { revision: dto.revision }
}
