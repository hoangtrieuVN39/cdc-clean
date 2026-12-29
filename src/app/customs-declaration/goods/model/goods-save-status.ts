/**
 * How one save ended.
 * `leftover`: nothing failed, but a row is invalid or text was typed while saving.
 * `outdated`: the declaration changed elsewhere, so nothing was saved and the rows reload.
 */
export type SaveResult = 'saved' | 'failed' | 'leftover' | 'outdated';

export type GoodsSaveStatus =
  'idle' | 'unsaved' | 'invalid' | 'saving' | 'saved' | 'failed';

/**
 * Derives the save indicator status and `hasUnsavedChanges` flag from raw save state.
 */
export function getGoodsSaveStatus(
  isSaving: boolean,
  lastSaveResult: SaveResult | null,
  hasInvalidDraft: boolean,
  changedCount: number,
) {
  let status: GoodsSaveStatus = 'idle';
  if (isSaving) {
    status = 'saving';
  } else if (
    (lastSaveResult === 'failed' || lastSaveResult === 'outdated') &&
    changedCount > 0
  ) {
    status = 'failed';
  } else if (hasInvalidDraft) {
    status = 'invalid';
  } else if (changedCount > 0) {
    status = 'unsaved';
  } else if (lastSaveResult === 'saved') {
    status = 'saved';
  }

  const hasUnsavedChanges = isSaving || changedCount > 0;

  return {status, hasUnsavedChanges};
}
