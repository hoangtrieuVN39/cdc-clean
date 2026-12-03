export type JsonRecord = Readonly<Record<string, unknown>>

/** The one object guard of the project. Fields stay `unknown`: callers still check each one they read. */
export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
