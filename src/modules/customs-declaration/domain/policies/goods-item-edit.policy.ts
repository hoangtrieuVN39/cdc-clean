/** POLICY: what a user may type into an editable goods cell. Pure. */

export type GoodsItemEditField = 'itemCode' | 'hsCode' | 'description'

/** HS codes are numeric: 6 digits internationally, up to 12 with national extensions. */
const HS_CODE_PATTERN = /^\d{6,12}$/

/** A cell cleared or left blank means "no value", which the Platform stores as null. */
export function normalizeGoodsItemEditValue(value: string): string | null {
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/** Blank is allowed (the row may be incomplete); anything else must be a numeric HS code. */
export function isValidGoodsItemEditValue(field: GoodsItemEditField, value: string): boolean {
  if (field !== 'hsCode') {
    return true
  }
  const normalized = normalizeGoodsItemEditValue(value)
  return normalized === null || HS_CODE_PATTERN.test(normalized)
}
