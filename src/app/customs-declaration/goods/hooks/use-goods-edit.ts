import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { CustomsDeclarationService, GoodsItem, GoodsItemEditField, UpdateGoodsItemInput } from '@/modules/customs-declaration'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import {
  EMPTY_DRAFTS,
  changedItems,
  draftValue,
  hasInvalidDraft,
  isDraftInvalid,
  pruneUnchangedDrafts,
  sendableInputs,
  setDraftField,
  type GoodsDrafts,
} from '../model/goods-edit-draft'
import { goodsUpdateFailureEffect, type GoodsUpdateEffect } from '../model/goods-update-effect'
import { getGoodsSaveStatus, GoodsSaveStatus } from '../model/goods-save-status'

/** Typing pauses this long before the changed rows are sent. */
export const AUTOSAVE_DEBOUNCE_MS = 1000

export interface GoodsEditState {
  valueOf: (item: GoodsItem, field: GoodsItemEditField) => string
  isInvalid: (item: GoodsItem, field: GoodsItemEditField) => boolean
  setField: (item: GoodsItem, field: GoodsItemEditField, value: string) => void
  status: GoodsSaveStatus
  /** Typed text not yet on the Platform: waiting, held back by an invalid cell, saving, or failed. */
  hasUnsaved: boolean
  /** Sends the changed rows now (cell blur, retry). */
  flush: () => void
}

/** A save from sending until the cache shows it; `savedRevision` is set once Platform answered. */
interface SaveInFlight {
  controller: AbortController
  sent: ReadonlyMap<string, UpdateGoodsItemInput>
  savedRevision: string | null
}

/**
 * HOOK: inline edits of the goods rows. Typed text is kept as drafts over the rows and saved automatically
 * once typing pauses, one request at a time. `revision` and `items` come from the server-state cache, which
 * a save updates itself: a save counts as done once they show it.
 * `onFailure` receives what a failed save should show or trigger.
 */
export function useGoodsEdit(
  customsDeclarationService: Pick<CustomsDeclarationService, 'updateGoodsItems'>,
  shipmentId: string,
  revision: string | null,
  items: readonly GoodsItem[],
  onFailure: (effect: GoodsUpdateEffect) => void,
): GoodsEditState {
  const t = useT()
  const [drafts, setDrafts] = useState<GoodsDrafts>(EMPTY_DRAFTS)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)

  // The save loop reads the latest values through refs: it must not restart on every keystroke.
  const draftsRef = useRef(drafts)
  const itemsRef = useRef(items)
  const revisionRef = useRef(revision)
  const onFailureRef = useRef(onFailure)
  const inFlight = useRef<SaveInFlight | null>(null)

  itemsRef.current = items
  revisionRef.current = revision
  onFailureRef.current = onFailure
  const commitDrafts = useCallback((next: GoodsDrafts) => {
    draftsRef.current = next
    setDrafts(next)
  }, [])

  // The cache now shows the save: drop the drafts it covered. Text typed meanwhile still differs from what the
  // save wrote, so it stays, even when the rows have not caught up with the new revision yet.
  const finishSave = useCallback(
    (save: SaveInFlight) => {
      inFlight.current = null
      setSaving(false)
      setResult('saved')
      commitDrafts(pruneUnchangedDrafts(draftsRef.current, itemsRef.current, save.sent))
    },
    [commitDrafts],
  )

  // A new revision is either our save reaching the cache, or a change from elsewhere (first load, import,
  // reload, conflict), which starts over from the server's rows.
  useEffect(() => {
    const save = inFlight.current
    if (save?.savedRevision === null) return
    if (save) {
      finishSave(save)
      if (revision === save.savedRevision) return
    }
    commitDrafts(EMPTY_DRAFTS)
    setResult(null)
  }, [revision, finishSave, commitDrafts])

  // Rows the cache brings in (a save that lands a render late, another page) may already match a draft.
  useEffect(() => {
    if (inFlight.current === null) commitDrafts(pruneUnchangedDrafts(draftsRef.current, items))
  }, [items, commitDrafts])

  const run = useCallback(async () => {
    if (inFlight.current !== null) return // the finished save re-arms the timer if more text came in meanwhile

    const sent = sendableInputs(itemsRef.current, draftsRef.current)
    const expectedRevision = revisionRef.current
    if (sent.length === 0 || expectedRevision === null) return

    const save: SaveInFlight = {
      controller: new AbortController(),
      sent: new Map(sent.map((row) => [row.id, row])),
      savedRevision: null,
    }
    inFlight.current = save
    setSaving(true)
    try {
      const response = await customsDeclarationService.updateGoodsItems(
        shipmentId,
        { expectedRevision, items: sent },
        save.controller.signal,
      )

      const confirmed = { ...save, savedRevision: response.revision }
      inFlight.current = confirmed
      // Usually the cache reaches the screen a tick later (see the revision effect); it may already have.
      if (revisionRef.current === response.revision) finishSave(confirmed)
    } catch (error) {
      inFlight.current = null
      setSaving(false)

      const effect = goodsUpdateFailureEffect(error, t)
      if (effect.status === 'conflict') {
        commitDrafts(EMPTY_DRAFTS)
        setResult(null)
      } else {
        const pruned = pruneUnchangedDrafts(draftsRef.current, itemsRef.current)
        if (pruned !== draftsRef.current) commitDrafts(pruned)
        if (effect.status === 'failed') setResult('failed')
      }
      if (effect.toast) onFailureRef.current(effect)
    }
  }, [customsDeclarationService, shipmentId, t, commitDrafts, finishSave])

  // Debounce: every draft change restarts the wait. A failed save is not retried until the next edit or `flush`.
  useEffect(() => {
    if (drafts.size === 0 || result === 'failed') return
    const timer = setTimeout(() => void run(), AUTOSAVE_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [drafts, result, run])

  // Unmounting abandons the wait and cancels the request; whatever was not confirmed is reloaded next time.
  useEffect(() => () => inFlight.current?.controller.abort(), [])

  const changedCount = useMemo(() => changedItems(items, drafts).length, [items, drafts])
  const invalid = useMemo(() => hasInvalidDraft(items, drafts), [items, drafts])
  const { status, hasUnsaved } = getGoodsSaveStatus(saving, result, invalid, changedCount)

  // Closing the tab mid-wait can lose text: only a warning, the save itself cannot be guaranteed there.
  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])

  const valueOf = useCallback((item: GoodsItem, field: GoodsItemEditField) => draftValue(drafts, item, field), [drafts])
  const isInvalid = useCallback((item: GoodsItem, field: GoodsItemEditField) => isDraftInvalid(drafts, item, field), [drafts])
  const setField = useCallback(
    (item: GoodsItem, field: GoodsItemEditField, value: string) => {
      setResult(null)
      const current = itemsRef.current.find((row) => row.id === item.id) ?? item
      commitDrafts(setDraftField(draftsRef.current, current, field, value, inFlight.current?.sent))
    },
    [commitDrafts],
  )
  const flush = useCallback(() => void run(), [run])

  return { valueOf, isInvalid, setField, status, hasUnsaved, flush }
}
