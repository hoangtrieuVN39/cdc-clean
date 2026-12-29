import type { GoodsCatalogPage, GoodsImportResponse } from '../../application'
import { GoodsCatalogItem } from '../../domain'
import { GoodsCatalogItemDTO, GoodsImportResponseDTO, GoodsCatalogPageDTO } from './goods-catalog.dto'

function toGoodsCatalogItem(dto: GoodsCatalogItemDTO): GoodsCatalogItem {
  return new GoodsCatalogItem({ ...dto }) // fields are identical 1:1, so spreading is fine
}

export function toGoodsCatalogPage(dto: GoodsCatalogPageDTO): GoodsCatalogPage {
  return {
    items: dto.items.map(toGoodsCatalogItem),
    nextCursor: dto.nextCursor,
  }
}

export function toGoodsImportResponse(dto: GoodsImportResponseDTO): GoodsImportResponse {
  const { catalogImport } = dto
  return {
    requested: catalogImport.requested,
    added: catalogImport.added,
    skippedDuplicates: catalogImport.skippedDuplicates.map((duplicate) => ({
      ...duplicate,
      matchedGoodsItemIds: [...duplicate.matchedGoodsItemIds],
    })),
    notFound: [...catalogImport.notFound],
    droppedFields: catalogImport.droppedFields.map((droppedField) => ({ ...droppedField })),
  }
}
