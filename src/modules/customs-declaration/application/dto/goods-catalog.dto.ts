import type { CustomsDeclaration, GoodsCatalogItem } from '../../domain'

export interface GoodsCatalogPageRequest {
  q?: string
  cursor?: string
  limit?: number
}

export interface GoodsCatalogPage {
  items: GoodsCatalogItem[]
  /** Pass back as `cursor` to load the next page; `null` on the last page. */
  nextCursor: string | null
}

export interface GoodsImportInput {
  expectedRevision: string
  catalogItemIds: string[]
  position?: number
}

export interface GoodsImportRequest {
  expectedRevision: string
  catalogItemIds: string[]
  position?: number
}

export interface GoodsImportResponse {
  customsDeclaration: CustomsDeclaration
  requested: number
  added: number
  skippedDuplicates: GoodsCatalogSkippedDuplicate[]
  notFound: string[]
  droppedFields: GoodsCatalogDroppedField[]
}

export interface GoodsCatalogSkippedDuplicate {
  catalogItemId: string
  name: string
  matchedGoodsItemIds: string[]
}

export interface GoodsCatalogDroppedField {
  catalogItemId: string
  field: string
  reason: 'UNIT_NOT_MAPPED' | 'EXPORT_DECLARATION'
}
