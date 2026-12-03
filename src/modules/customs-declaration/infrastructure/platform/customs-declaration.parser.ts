import { readArray, readNullableString, readNumber, readRecord, readString } from '@/lib/validation/fields'
import { JsonRecord } from '@/lib/validation/json-record'
import { CustomsDeclarationDTO, GoodsItemDTO, GoodsItemPageDTO, UpdateGoodsItemsDTO } from './customs-declaration.dto'

/** Reads the declaration fields from an already-checked record; shared with the import response. */
export function readCustomsDeclarationFields(record: JsonRecord, path: string): CustomsDeclarationDTO {
  return {
    id: readString(record, 'id', path),
    shipmentId: readString(record, 'shipmentId', path),
    revision: readString(record, 'revision', path),
  }
}

export function parseCustomsDeclaration(payload: unknown): CustomsDeclarationDTO {
  const path = 'customsDeclaration'
  return readCustomsDeclarationFields(readRecord(payload, path), path)
}

function parseGoodsItem(value: unknown, path: string): GoodsItemDTO {
  const record = readRecord(value, path)
  const dataPath = `${path}.data`
  const data = readRecord(record.data, dataPath)
  return {
    id: readString(record, 'id', path),
    position: readNumber(record, 'position', path),
    data: {
      itemCode: readNullableString(data, 'itemCode', dataPath),
      hsCode: readNullableString(data, 'hsCode', dataPath),
      description: readNullableString(data, 'description', dataPath),
    },
  }
}

export function parseGoodsItemPage(payload: unknown): GoodsItemPageDTO {
  const path = 'goodsPage'
  const record = readRecord(payload, path)
  return {
    items: readArray(record, 'items', path, parseGoodsItem),
    nextCursor: readNullableString(record, 'nextCursor', path),
  }
}

export function parseUpdateGoodsItemsResponse(payload: unknown): UpdateGoodsItemsDTO {
  const path = 'updateGoodsItems'
  return { revision: readString(readRecord(payload, path), 'revision', path) }
}
