import type { GoodsItemPage } from '../../application'
import { GoodsItem } from '../../domain'
import { GoodsItemDTO, GoodsItemPageDTO } from './customs-declaration.dto'

function toGoodsItem(dto: GoodsItemDTO): GoodsItem {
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
