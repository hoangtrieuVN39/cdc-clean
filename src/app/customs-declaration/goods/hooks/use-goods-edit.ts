import { useCallback, useEffect, useRef, useState } from 'react';

import {
  CustomsDeclarationRevisionConflictError,
  type CustomsDeclarationService,
  type GoodsItem,
  type GoodsItemEditField,
  type UpdateGoodsItemInput,
} from '@/modules/customs-declaration';
import type { Pagination } from '@/shared/hooks/use-cursor-pagination';
import {
  EMPTY_DRAFTS,
  draftValue,
  hasInvalidDraft,
  isDraftField,
  isDraftInvalid,
  removeSavedDrafts,
  sendableInputs,
  setDraftField,
  type GoodsDrafts,
  type GoodsEditState,
} from '../model/goods-edit-draft';
import { getGoodsSaveStatus, type SaveResult } from '../model/goods-save-status';
import type { GoodsEditFailure } from '../model/goods-update-result';

/** Wait time after the latest keystroke before triggering an automatic save. */
const AUTOSAVE_DEBOUNCE_MS = 60_000;

type InputsById = ReadonlyMap<string, UpdateGoodsItemInput>;

/** Latest hook values read by async callbacks and page-leave handlers without re-subscribing effects. */
interface GoodsEditSnapshot {
  drafts: GoodsDrafts;
  items: readonly GoodsItem[];
  shipmentId: string;
  onFailure: (failure: GoodsEditFailure) => void;
}

interface UseGoodsEditOptions {
  onFailure: (failure: GoodsEditFailure) => void;
}

/**
 * Keeps typed text as drafts until Platform has saved it.
 * A save starts 60 s after the last edit, on the import button, on "retry", on leaving the screen, or on closing the tab.
 * Steps: drafts -> valid rows -> PUT -> cache event updates the table (`useGoodsItems`) -> saved drafts are removed.
 * When the declaration changed elsewhere, the table reloads and the drafts stay until the user retries.
 */
export function useGoodsEdit(
  customsDeclarationService: Pick<
    CustomsDeclarationService,
    'updateGoodsItems'
  >,
  shipmentId: string,
  goodsItems: Omit<Pagination<GoodsItem>, 'reset' | 'setItems'>,
  { onFailure }: UseGoodsEditOptions,
): GoodsEditState {
  const { items, loading, loadingMore, error, loadMoreError, hasMore, loadMore } =
    goodsItems;
  const [drafts, setDrafts] = useState<GoodsDrafts>(EMPTY_DRAFTS);
  const [autosaveDueAt, setAutosaveDueAt] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaveResult, setLastSaveResult] = useState<SaveResult | null>(null);

  // `null` when idle. Only one save runs at a time, except for the last one sent when the tab closes.
  // The promise never rejects.
  const activeSaveRef = useRef<Promise<SaveResult> | null>(null);

  // Rows sent but not confirmed: the save is running, or it failed and Platform may still have applied it.
  const unconfirmedIdsRef = useRef<ReadonlySet<string>>(new Set());
  const isMountedRef = useRef(true);

  // Keep latest state in a ref so timers, page-leave listeners and unmount cleanup always flush current drafts.
  const latestStateRef = useRef<GoodsEditSnapshot>({
    drafts,
    items,
    shipmentId,
    onFailure,
  });

  latestStateRef.current = { drafts, items, shipmentId, onFailure };

  const hasInvalidDrafts = hasInvalidDraft(drafts, items);

  const { status, hasUnsavedChanges } = getGoodsSaveStatus(
    isSaving,
    lastSaveResult,
    hasInvalidDrafts,
    drafts.size,
  );

  // --- Cells: read and edit drafts ---

  /** Returns the current display value for a cell (draft if edited, otherwise saved value). */
  const valueOf = useCallback(
    (item: GoodsItem, field: GoodsItemEditField) =>
      draftValue(drafts, item, field),
    [drafts],
  );

  /** Returns whether a specific cell has unsaved edits (used to render muted text until saved). */
  const isUnsaved = useCallback(
    (item: GoodsItem, field: GoodsItemEditField) =>
      isDraftField(drafts, item, field),
    [drafts],
  );

  /** Returns whether a specific cell currently fails validation. */
  const isInvalid = useCallback(
    (item: GoodsItem, field: GoodsItemEditField) =>
      isDraftInvalid(drafts, item, field),
    [drafts],
  );

  /** Records a cell edit, resets the debounce deadline, and clears the last save result. */
  const setField = useCallback(
    (item: GoodsItem, field: GoodsItemEditField, value: string) => {
      const isUnconfirmed = unconfirmedIdsRef.current.has(item.id);

      setDrafts(current =>
        setDraftField(current, item, field, value, isUnconfirmed),
      );

      setAutosaveDueAt(Date.now() + AUTOSAVE_DEBOUNCE_MS);
      setLastSaveResult(null);
    },
    [],
  );

  // --- Save: each function calls the next one ---

  // The save functions read changing values from refs only, so effects may call them from an older render.

  /** Saves on the user's request and says why when something is left unsaved; a failed request already said so. */
  const save = async (): Promise<boolean> => {
    const result = await saveDrafts();
    const latest = latestStateRef.current;
    if (result === 'saved') {
      return true;
    }

    if (hasInvalidDraft(latest.drafts, latest.items)) {
      latest.onFailure({ reason: 'invalidRows' });
    } else if (result === 'leftover') {
      latest.onFailure({ reason: 'typedMeanwhile' });
    }

    return false;
  };

  /** Saves the drafts. While another save is running, waits for it and then sends only what it left behind. */
  const saveDrafts = async (): Promise<SaveResult> => {
    if (activeSaveRef.current) {
      const result = await activeSaveRef.current;

      // Outdated rows must be reloaded and checked by the user first.
      return result === 'saved' || result === 'outdated'
        ? result
        : saveDrafts();
    }

    return sendDrafts();
  };

  /** Sends every valid changed row right away, even rows that a running save already covers. */
  const sendDrafts = async (): Promise<SaveResult> => {
    const latest = latestStateRef.current;
    const inputs = sendableInputs(latest.drafts, latest.items);
    if (inputs.length === 0) {
      return latest.drafts.size === 0 ? 'saved' : 'leftover';
    }

    const inputsById = new Map(inputs.map(input => [input.id, input]));

    unconfirmedIdsRef.current = new Set([
      ...unconfirmedIdsRef.current,
      ...inputsById.keys(),
    ]);

    activeSaveRef.current = sendInputs(inputsById);
    const result = await activeSaveRef.current;
    activeSaveRef.current = null;
    return result;
  };

  /** Calls Platform and updates the save status; a failure is reported here and returned, not thrown. */
  const sendInputs = async (inputsById: InputsById): Promise<SaveResult> => {
    let result: SaveResult;

    setIsSaving(true);

    try {
      await customsDeclarationService.updateGoodsItems(
        latestStateRef.current.shipmentId,
        {
          items: [...inputsById.values()],
        },
      );

      result = applySavedInputs(inputsById);
    } catch (error) {
      result = 'failed';
      if (error instanceof CustomsDeclarationRevisionConflictError) {
        result = 'outdated';
        // Platform now refuses every earlier request too, so the reloaded rows are final.
        unconfirmedIdsRef.current = new Set();
      }
      // After unmount the cleanup effect reports the final result instead.
      if (isMountedRef.current) {
        latestStateRef.current.onFailure({ reason: 'saveFailed', error });
      }
    }

    setLastSaveResult(result);
    setIsSaving(false);

    return result;
  };

  /** Removes the saved values from the drafts, keeping any text typed while the request was running. */
  const applySavedInputs = (inputsById: InputsById): SaveResult => {
    unconfirmedIdsRef.current = new Set(
      [...unconfirmedIdsRef.current].filter(id => !inputsById.has(id)),
    );

    setDrafts(current => removeSavedDrafts(current, inputsById));

    // A save waiting for this one starts before the next render, so it needs the saved rows and drafts now.
    const latest = latestStateRef.current;

    const items = latest.items.map(item => {
      const input = inputsById.get(item.id);

      return input ? item.withEdits(input) : item;
    });

    const drafts = removeSavedDrafts(latest.drafts, inputsById);
    latestStateRef.current = { ...latest, items, drafts };

    return drafts.size === 0 ? 'saved' : 'leftover';
  };

  // --- When a save starts by itself ---

  // Schedule autosave after the debounce deadline; pause while saving or after a failure until the user retries or edits.
  useEffect(() => {
    if (
      autosaveDueAt === null ||
      isSaving ||
      status === 'failed' ||
      drafts.size === 0
    ) {
      return;
    }

    // An in-flight save may delay the next batch without moving its deadline.
    const delay = Math.max(0, autosaveDueAt - Date.now());
    const timer = setTimeout(() => void saveDrafts(), delay);

    return () => clearTimeout(timer);
  }, [autosaveDueAt, drafts.size, isSaving, status]);

  // Save when navigating away within the app (component unmount), and say so if anything is left behind.
  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;

      void saveDrafts().then(result => {
        if (result !== 'saved') {
          latestStateRef.current.onFailure({ reason: 'leftUnsaved' });
        }
      });
    };
  }, []);

  // Warn before the tab closes, and save only once it really does.
  useEffect(() => {
    if (!hasUnsavedChanges) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) =>
      event.preventDefault();

    // Too late to wait for a running save, so send everything at once.
    const handlePageHide = () => void sendDrafts();

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [hasUnsavedChanges]);

  // --- After the rows change: match the drafts to them ---

  // Once the rows reload, a draft that Platform already holds is no longer a change.
  useEffect(() => {
    const confirmedItemsById = new Map(
      items
        .filter(item => !unconfirmedIdsRef.current.has(item.id))
        .map(item => [item.id, item]),
    );

    setDrafts(current => removeSavedDrafts(current, confirmedItemsById));
  }, [items]);

  // A reload brings back only the first page: load on until every edited row is there, and drop drafts of deleted rows.
  useEffect(() => {
    const loadedIds = new Set(items.map(item => item.id));
    const isComplete = [...drafts.keys()].every(id => loadedIds.has(id));
    const isListReady =
      !loading && !loadingMore && error == null && loadMoreError == null;

    if (isComplete || !isListReady) {
      return;
    }

    if (hasMore) {
      loadMore();
      return;
    }

    setDrafts(
      current => new Map([...current].filter(([id]) => loadedIds.has(id))),
    );

    latestStateRef.current.onFailure({ reason: 'rowsGone' });
  }, [
    drafts,
    items,
    loading,
    loadingMore,
    error,
    loadMoreError,
    hasMore,
    loadMore,
  ]);

  return { valueOf, isUnsaved, isInvalid, setField, status, save };
}
