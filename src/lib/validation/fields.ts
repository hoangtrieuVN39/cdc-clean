import { isRecord, type JsonRecord } from './json-record'
import { MalformedDataError } from './malformed-data.error'

/**
 * Field readers for untrusted JSON. Each one checks a single field and throws
 * `MalformedDataError` naming the full path, so a bad payload says exactly where it broke.
 */

export function readRecord(value: unknown, path: string): JsonRecord {
  if (!isRecord(value)) {
    throw new MalformedDataError(path, `Expected an object at "${path}"`)
  }
  return value
}

export function readString(record: JsonRecord, key: string, path: string): string {
  const value = record[key]
  if (typeof value !== 'string') {
    throw new MalformedDataError(`${path}.${key}`)
  }
  return value
}

export function readNullableString(record: JsonRecord, key: string, path: string): string | null {
  const value = record[key]
  if (value === null || value === undefined) {
    return null
  }
  if (typeof value !== 'string') {
    throw new MalformedDataError(`${path}.${key}`)
  }
  return value
}

export function readNumber(record: JsonRecord, key: string, path: string): number {
  const value = record[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new MalformedDataError(`${path}.${key}`)
  }
  return value
}

export function readBoolean(record: JsonRecord, key: string, path: string): boolean {
  const value = record[key]
  if (typeof value !== 'boolean') {
    throw new MalformedDataError(`${path}.${key}`)
  }
  return value
}

export function readArray<T>(
  record: JsonRecord,
  key: string,
  path: string,
  readItem: (item: unknown, itemPath: string) => T,
): T[] {
  const value = record[key]
  if (!Array.isArray(value)) {
    throw new MalformedDataError(`${path}.${key}`)
  }
  return value.map((item, index) => readItem(item, `${path}.${key}[${index}]`))
}

export function readStringItem(item: unknown, itemPath: string): string {
  if (typeof item !== 'string') {
    throw new MalformedDataError(itemPath)
  }
  return item
}

export function readOneOf<T extends string>(
  record: JsonRecord,
  key: string,
  path: string,
  allowed: readonly T[],
): T {
  const value = readString(record, key, path)
  if (!(allowed as readonly string[]).includes(value)) {
    throw new MalformedDataError(`${path}.${key}`)
  }
  return value as T
}
