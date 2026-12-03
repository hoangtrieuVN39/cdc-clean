import {
  readArray,
  readBoolean,
  readNullableString,
  readNumber,
  readOneOf,
  readRecord,
  readString,
  readStringItem,
} from '@/lib/validation/fields'
import { readCustomsDeclarationFields } from './customs-declaration.parser'
import {
  GOODS_CATALOG_DROP_REASONS,
  GoodsCatalogDroppedFieldDTO,
  GoodsCatalogItemDTO,
  GoodsCatalogSkippedDuplicateDTO,
  GoodsImportResponseDTO,
  GoodsCatalogPageDTO,
} from './goods-catalog.dto'

function parseGoodsCatalogItem(value: unknown, path: string): GoodsCatalogItemDTO {
  const record = readRecord(value, path)
  return {
    id: readString(record, 'id', path),
    name: readString(record, 'name', path),
    itemCode: readNullableString(record, 'itemCode', path),
    hsCode: readNullableString(record, 'hsCode', path),
    originCountryCode: readNullableString(record, 'originCountryCode', path),
    unit1Code: readNullableString(record, 'unit1Code', path),
    unit2Code: readNullableString(record, 'unit2Code', path),
    importTariffCode: readNullableString(record, 'importTariffCode', path),
    vatTariffCode: readNullableString(record, 'vatTariffCode', path),
    inDeclaration: readBoolean(record, 'inDeclaration', path),
  }
}

export function parseGoodsCatalogPage(payload: unknown): GoodsCatalogPageDTO {
  const path = 'goodsCatalog'
  const record = readRecord(payload, path)
  return {
    items: readArray(record, 'items', path, parseGoodsCatalogItem),
    nextCursor: readNullableString(record, 'nextCursor', path),
  }
}

function parseSkippedDuplicate(value: unknown, path: string): GoodsCatalogSkippedDuplicateDTO {
  const record = readRecord(value, path)
  return {
    catalogItemId: readString(record, 'catalogItemId', path),
    name: readString(record, 'name', path),
    matchedGoodsItemIds: readArray(record, 'matchedGoodsItemIds', path, readStringItem),
  }
}

function parseDroppedField(value: unknown, path: string): GoodsCatalogDroppedFieldDTO {
  const record = readRecord(value, path)
  return {
    catalogItemId: readString(record, 'catalogItemId', path),
    field: readString(record, 'field', path),
    reason: readOneOf(record, 'reason', path, GOODS_CATALOG_DROP_REASONS),
  }
}

export function parseGoodsImportResponse(payload: unknown): GoodsImportResponseDTO {
  const path = 'importGoodsFromCatalog'
  const record = readRecord(payload, path)
  const summaryPath = `${path}.catalogImport`
  const summary = readRecord(record.catalogImport, summaryPath)
  return {
    ...readCustomsDeclarationFields(record, path),
    catalogImport: {
      requested: readNumber(summary, 'requested', summaryPath),
      added: readNumber(summary, 'added', summaryPath),
      skippedDuplicates: readArray(summary, 'skippedDuplicates', summaryPath, parseSkippedDuplicate),
      notFound: readArray(summary, 'notFound', summaryPath, readStringItem),
      droppedFields: readArray(summary, 'droppedFields', summaryPath, parseDroppedField),
    },
  }
}
