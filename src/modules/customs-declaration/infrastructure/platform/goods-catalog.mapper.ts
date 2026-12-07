import type { GoodsCatalogPage, GoodsImportResponse } from '../../application'
import { GoodsCatalogItem } from '../../domain'
import { toCustomsDeclaration } from './customs-declaration.mapper'
import { GoodsCatalogItemDTO, GoodsImportResponseDTO, GoodsCatalogPageDTO } from './goods-catalog.dto'

export function toGoodsCatalogItem(dto: GoodsCatalogItemDTO): GoodsCatalogItem {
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
    customsDeclaration: toCustomsDeclaration(dto),
    requested: catalogImport.requested,
    added: catalogImport.added,
    skippedDuplicates: catalogImport.skippedDuplicates.map(
      (d) => ({
        ...d,
        matchedGoodsItemIds: [...d.matchedGoodsItemIds],
      })),
    notFound: [...catalogImport.notFound],
    droppedFields: catalogImport.droppedFields.map((f) => ({ ...f })),
  }
}
