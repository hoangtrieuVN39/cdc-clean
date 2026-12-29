import {
  type GoodsItem,
  isValidGoodsItemEditValue,
  normalizeGoodsItemEditValue,
  type GoodsItemEditField,
  type UpdateGoodsItemInput,
} from '@/modules/customs-declaration';

import type {GoodsSaveStatus} from './goods-save-status';

/** Fields that can be edited directly in the goods table. */
const EDITABLE_FIELDS: readonly GoodsItemEditField[] = [
  'itemCode',
  'hsCode',
  'description',
];

/** Draft values by item ID, containing only fields that differ from saved data. */
export type GoodsDrafts = ReadonlyMap<
  string,
  Readonly<Partial<Record<GoodsItemEditField, string>>>
>;

export const EMPTY_DRAFTS: GoodsDrafts = new Map();

/** What the goods table needs to show and edit its cells. */
export interface GoodsEditState {
  valueOf: (item: GoodsItem, field: GoodsItemEditField) => string;
  isUnsaved: (item: GoodsItem, field: GoodsItemEditField) => boolean;
  isInvalid: (item: GoodsItem, field: GoodsItemEditField) => boolean;
  setField: (item: GoodsItem, field: GoodsItemEditField, value: string) => void;
  status: GoodsSaveStatus;
  /** Saves now instead of waiting for the autosave; resolves to whether everything was saved. */
  save: () => Promise<boolean>;
}

/** Returns the saved field value, mapping `null` to an empty input string. */
const savedValue = (item: GoodsItem, field: GoodsItemEditField): string =>
  item[field] ?? '';

/** Returns the draft value when present, otherwise the saved value. */
export function draftValue(
  drafts: GoodsDrafts,
  item: GoodsItem,
  field: GoodsItemEditField,
): string {
  return drafts.get(item.id)?.[field] ?? savedValue(item, field);
}

/** Checks whether one cell currently has an unsaved draft value. */
export function isDraftField(
  drafts: GoodsDrafts,
  item: GoodsItem,
  field: GoodsItemEditField,
): boolean {
  return drafts.get(item.id)?.[field] !== undefined;
}

/** Checks whether one draft cell violates its field policy. */
export function isDraftInvalid(
  drafts: GoodsDrafts,
  item: GoodsItem,
  field: GoodsItemEditField,
): boolean {
  const draftFieldValue = drafts.get(item.id)?.[field];

  return (
    draftFieldValue !== undefined &&
    !isValidGoodsItemEditValue(field, draftFieldValue)
  );
}

/**
 * Records a typed value in `drafts` without mutating the previous map.
 * Typing the saved value back removes that field, unless the row is unconfirmed:
 * a running or failed save may have changed it on Platform, so the old value must be sent again.
 */
export function setDraftField(
  drafts: GoodsDrafts,
  item: GoodsItem,
  field: GoodsItemEditField,
  value: string,
  isUnconfirmed = false,
): GoodsDrafts {
  const nextDrafts = new Map(drafts);
  const itemDraft = {...nextDrafts.get(item.id)};

  // Compare normalized values so whitespace-only changes do not count as edits.
  const matchesSaved =
    normalizeGoodsItemEditValue(value) ===
    normalizeGoodsItemEditValue(savedValue(item, field));

  if (matchesSaved && !isUnconfirmed) {
    delete itemDraft[field];
  } else {
    itemDraft[field] = value;
  }

  // Drop the row entry once none of its fields differ from saved data.
  if (Object.keys(itemDraft).length === 0) {
    nextDrafts.delete(item.id);
  } else {
    nextDrafts.set(item.id, itemDraft);
  }

  return nextDrafts;
}

/** Returns rows with at least one changed field in display order. */
export function changedItems(
  drafts: GoodsDrafts,
  items: readonly GoodsItem[],
): GoodsItem[] {
  return items.filter(item => drafts.has(item.id));
}

/** Checks whether any draft field in one item is invalid. */
const isItemDraftInvalid = (drafts: GoodsDrafts, item: GoodsItem) =>
  EDITABLE_FIELDS.some(field => isDraftInvalid(drafts, item, field));

/** Checks whether any draft cell in the table is invalid. */
export function hasInvalidDraft(
  drafts: GoodsDrafts,
  items: readonly GoodsItem[],
): boolean {
  return changedItems(drafts, items).some(item =>
    isItemDraftInvalid(drafts, item),
  );
}

/** Returns the normalized update payload of changed rows; invalid rows are held back without blocking valid ones. */
export function sendableInputs(
  drafts: GoodsDrafts,
  items: readonly GoodsItem[],
): UpdateGoodsItemInput[] {
  return changedItems(drafts, items)
    .filter(item => !isItemDraftInvalid(drafts, item))
    .map(item => ({
      id: item.id,
      itemCode: normalizeGoodsItemEditValue(
        draftValue(drafts, item, 'itemCode'),
      ),
      hsCode: normalizeGoodsItemEditValue(draftValue(drafts, item, 'hsCode')),
      description: normalizeGoodsItemEditValue(
        draftValue(drafts, item, 'description'),
      ),
    }));
}

/**
 * Removes draft fields that match what was just saved while preserving text typed during an in-flight save.
 * Returns the original `drafts` reference when nothing was removed to avoid unnecessary re-renders.
 */
export function removeSavedDrafts(
  drafts: GoodsDrafts,
  savedInputsById: ReadonlyMap<string, UpdateGoodsItemInput>,
): GoodsDrafts {
  if (drafts.size === 0 || savedInputsById.size === 0) {
    return drafts;
  }

  let didRemove = false;
  const nextDrafts = new Map(drafts);

  for (const [itemId, draftFields] of drafts) {
    const savedInput = savedInputsById.get(itemId);
    if (!savedInput) {
      continue;
    }

    const remainingFields = {...draftFields};

    for (const field of EDITABLE_FIELDS) {
      const value = remainingFields[field];

      // Only clear fields whose normalized value matches what was just saved; newer edits stay for the next save.
      if (
        value !== undefined &&
        normalizeGoodsItemEditValue(value) === savedInput[field]
      ) {
        delete remainingFields[field];
        didRemove = true;
      }
    }

    if (Object.keys(remainingFields).length === 0) {
      nextDrafts.delete(itemId);
    } else {
      nextDrafts.set(itemId, remainingFields);
    }
  }

  return didRemove ? nextDrafts : drafts;
}
