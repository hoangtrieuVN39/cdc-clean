import {
  GoodsItem,
  isValidGoodsItemEditValue,
  normalizeGoodsItemEditValue,
  type GoodsItemEditField,
  type UpdateGoodsItemInput,
} from '@/modules/customs-declaration'

/** Where auto-save stands, for the indicator above the table. */
export type GoodsSaveStatus = 'idle' | 'unsaved' | 'invalid' | 'saving' | 'saved' | 'failed'

export const EDITABLE_FIELDS: readonly GoodsItemEditField[] = ['itemCode', 'hsCode', 'description']

/** Typed text per row id and field. A field is present only while it differs from the saved row. */
export type GoodsDrafts = ReadonlyMap<string, Readonly<Partial<Record<GoodsItemEditField, string>>>>

export const EMPTY_DRAFTS: GoodsDrafts = new Map()

const savedValue = (item: GoodsItem, field: GoodsItemEditField): string => item[field] ?? ''

/** VIEW MODEL: what the cell shows — the typed text, else the saved value. */
export function draftValue(drafts: GoodsDrafts, item: GoodsItem, field: GoodsItemEditField): string {
  return drafts.get(item.id)?.[field] ?? savedValue(item, field)
}

/**
 * Records typed text; typing the saved value back drops the draft so the row stops counting as changed,
 * unless an in-flight save is about to commit a different value for that field.
 */
export function setDraftField(
  drafts: GoodsDrafts,
  item: GoodsItem,
  field: GoodsItemEditField,
  value: string,
  inFlight?: ReadonlyMap<string, UpdateGoodsItemInput>,
): GoodsDrafts {
  const next = new Map(drafts)
  const row = { ...next.get(item.id) }
  const normalized = normalizeGoodsItemEditValue(value)
  const matchesSaved = normalized === normalizeGoodsItemEditValue(savedValue(item, field))
  const pending = inFlight?.get(item.id)
  const matchesInFlight = pending === undefined || normalized === pending[field]
  if (matchesSaved && matchesInFlight) delete row[field]
  else row[field] = value
  if (Object.keys(row).length === 0) next.delete(item.id)
  else next.set(item.id, row)
  return next
}

/** Rows of `items` that carry a draft, in table order. Drafts of rows no longer loaded are ignored. */
export function changedItems(items: readonly GoodsItem[], drafts: GoodsDrafts): GoodsItem[] {
  return items.filter((item) => drafts.has(item.id))
}

export function isDraftInvalid(drafts: GoodsDrafts, item: GoodsItem, field: GoodsItemEditField): boolean {
  const typed = drafts.get(item.id)?.[field]
  return typed !== undefined && !isValidGoodsItemEditValue(field, typed)
}

export function hasInvalidDraft(items: readonly GoodsItem[], drafts: GoodsDrafts): boolean {
  return changedItems(items, drafts).some((item) => EDITABLE_FIELDS.some((field) => isDraftInvalid(drafts, item, field)))
}

/** The full edited row for the batch update: every editable field, normalized (blank → null). */
export function toUpdateInputs(items: readonly GoodsItem[], drafts: GoodsDrafts): UpdateGoodsItemInput[] {
  return changedItems(items, drafts).map((item) => ({
    id: item.id,
    itemCode: normalizeGoodsItemEditValue(draftValue(drafts, item, 'itemCode')),
    hsCode: normalizeGoodsItemEditValue(draftValue(drafts, item, 'hsCode')),
    description: normalizeGoodsItemEditValue(draftValue(drafts, item, 'description')),
  }))
}

const isRowInvalid = (drafts: GoodsDrafts, item: GoodsItem) => EDITABLE_FIELDS.some((field) => isDraftInvalid(drafts, item, field))

/** Rows ready to auto-save: changed and valid. A row with an invalid cell waits until it is fixed; the others still go. */
export function sendableInputs(items: readonly GoodsItem[], drafts: GoodsDrafts): UpdateGoodsItemInput[] {
  const valid = changedItems(items, drafts).filter((item) => !isRowInvalid(drafts, item))
  return toUpdateInputs(valid, drafts)
}

/** After a save: drop the typed text the Platform now holds. Text typed while the request was in flight stays. */
export function pruneSavedDrafts(drafts: GoodsDrafts, saved: readonly UpdateGoodsItemInput[]): GoodsDrafts {
  const next = new Map(drafts)
  for (const row of saved) {
    const typed = { ...next.get(row.id) }
    for (const field of EDITABLE_FIELDS) {
      const value = typed[field]
      if (value !== undefined && normalizeGoodsItemEditValue(value) === row[field]) delete typed[field]
    }
    if (Object.keys(typed).length === 0) next.delete(row.id)
    else next.set(row.id, typed)
  }
  return next
}

/** Drops draft fields that already match the confirmed rows (e.g. reverted while a failing save was in flight). */
export function pruneUnchangedDrafts(drafts: GoodsDrafts, items: readonly GoodsItem[]): GoodsDrafts {
  if (drafts.size === 0) return drafts
  const byId = new Map(items.map((item) => [item.id, item]))
  let changed = false
  const next = new Map(drafts)
  for (const [id, fields] of drafts) {
    const item = byId.get(id)
    if (!item) continue
    const remaining = { ...fields }
    for (const field of EDITABLE_FIELDS) {
      const value = remaining[field]
      if (value !== undefined && normalizeGoodsItemEditValue(value) === normalizeGoodsItemEditValue(savedValue(item, field))) {
        delete remaining[field]
        changed = true
      }
    }
    if (Object.keys(remaining).length === 0) next.delete(id)
    else next.set(id, remaining)
  }
  return changed ? next : drafts
}

/** The rows as the Platform now holds them: `items` with the saved rows laid over. */
export function applySavedRows(items: readonly GoodsItem[], saved: ReadonlyMap<string, UpdateGoodsItemInput>): GoodsItem[] {
  if (saved.size === 0) return items as GoodsItem[]
  return items.map((item) => {
    const row = saved.get(item.id)
    return row ? new GoodsItem({ id: item.id, position: item.position, itemCode: row.itemCode, hsCode: row.hsCode, description: row.description }) : item
  })
}
