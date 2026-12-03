import { CustomsDeclarationDTO } from './customs-declaration.dto'

/** One row of `GET .../goods-catalog` (CustomsGoodsCatalogItemResponseDto), fields this module reads. */
export type GoodsCatalogItemDTO = {
  id: string
  name: string
  itemCode: string | null
  hsCode: string | null
  originCountryCode: string | null
  unit1Code: string | null
  unit2Code: string | null
  importTariffCode: string | null
  vatTariffCode: string | null
  inDeclaration: boolean
}

/** `GET .../goods-catalog` (CustomsGoodsCatalogPageResponseDto). */
export type GoodsCatalogPageDTO = {
  items: GoodsCatalogItemDTO[]
  nextCursor: string | null
}

export const GOODS_CATALOG_DROP_REASONS = ['UNIT_NOT_MAPPED', 'EXPORT_DECLARATION'] as const

export type GoodsCatalogSkippedDuplicateDTO = {
  catalogItemId: string
  name: string
  matchedGoodsItemIds: string[]
}

export type GoodsCatalogDroppedFieldDTO = {
  catalogItemId: string
  field: string
  reason: (typeof GOODS_CATALOG_DROP_REASONS)[number]
}

/** The `catalogImport` block (CustomsGoodsCatalogImportSummaryResponseDto). */
export type GoodsImportSummaryDTO = {
  requested: number
  added: number
  skippedDuplicates: GoodsCatalogSkippedDuplicateDTO[]
  notFound: string[]
  droppedFields: GoodsCatalogDroppedFieldDTO[]
}

/** `POST .../goods/from-catalog` (ImportCustomsGoodsFromCatalogResponseDto): the declaration plus `catalogImport`. */
export type GoodsImportResponseDTO = CustomsDeclarationDTO & {
  catalogImport: GoodsImportSummaryDTO
}
