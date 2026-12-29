import { readArray, readNullableString, readNumber, readRecord, readString } from '@/lib/validation/fields'
import { GoodsItemDTO, GoodsItemPageDTO, RevisionDTO } from './customs-declaration.dto'

export function parseRevision(payload: unknown): RevisionDTO {
  const path = 'customsDeclaration'
  return { revision: readString(readRecord(payload, path), 'revision', path) }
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
