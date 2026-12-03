import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { CustomsDeclarationService, GoodsItem, GoodsItemEditField, UpdateGoodsItemInput } from '@/modules/customs-declaration'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import {
  EMPTY_DRAFTS,
  applySavedRows,
  changedItems,
  draftValue,
  hasInvalidDraft,
  isDraftInvalid,
  pruneSavedDrafts,
  pruneUnchangedDrafts,
  sendableInputs,
  setDraftField,
  type GoodsDrafts,
  type GoodsSaveStatus,
} from '../model/goods-edit-draft'
import { goodsUpdateFailureEffect, type GoodsUpdateEffect } from '../model/goods-update-effect'

/** Typing pauses this long before the changed rows are sent. */
export const AUTOSAVE_DEBOUNCE_MS = 1000

export interface GoodsEditState {
  /** The loaded rows with everything already saved laid over, so cells never fall back to stale values. */
  items: GoodsItem[]
  valueOf: (item: GoodsItem, field: GoodsItemEditField) => string
  isInvalid: (item: GoodsItem, field: GoodsItemEditField) => boolean
  setField: (item: GoodsItem, field: GoodsItemEditField, value: string) => void
  status: GoodsSaveStatus
  /** Typed text not yet on the Platform: waiting, held back by an invalid cell, saving, or failed. */
  hasUnsaved: boolean
  /** The declaration's latest revision, moved forward by each save. */
  revision: string | null
  /** Sends the changed rows now (cell blur, retry). */
  flush: () => void
}

/**
 * HOOK: inline edits of the loaded goods rows. Typed text is kept as drafts apart from the rows and saved
 * automatically once typing pauses: one request at a time, each chained on the revision the last one returned.
 * `onFailure` receives what a failed save should show or trigger.
 */
export function useGoodsEdit(
  customsDeclarationService: Pick<CustomsDeclarationService, 'updateGoodsItems'>,
  shipmentId: string,
  loadedRevision: string | null,
  loadedItems: readonly GoodsItem[],
  onFailure: (effect: GoodsUpdateEffect) => void,
): GoodsEditState {
  const t = useT()
  const [drafts, setDrafts] = useState<GoodsDrafts>(EMPTY_DRAFTS)
  const [savedRows, setSavedRows] = useState<ReadonlyMap<string, UpdateGoodsItemInput>>(new Map())
  const [revision, setRevision] = useState<string | null>(loadedRevision)
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)

  const items = useMemo(() => applySavedRows(loadedItems, savedRows), [loadedItems, savedRows])

  // The save loop reads the latest values through refs: it must not restart on every keystroke.
  const draftsRef = useRef(drafts)
  const savedRowsRef = useRef(savedRows)
  const loadedItemsRef = useRef(loadedItems)
  const itemsRef = useRef(items)
  const revisionRef = useRef(revision)
  const inFlight = useRef<AbortController | null>(null)
  const inFlightSentRef = useRef<ReadonlyMap<string, UpdateGoodsItemInput>>(new Map())
  const onFailureRef = useRef(onFailure)
  loadedItemsRef.current = loadedItems
  itemsRef.current = items
  onFailureRef.current = onFailure
  const commitDrafts = useCallback((next: GoodsDrafts) => {
    draftsRef.current = next
    setDrafts(next)
  }, [])

  // The loaded declaration changed externally (first load, import, or reload): start over from it.
  // Skip when the change came from our own in-flight save or already matches `revisionRef`.
  useEffect(() => {
    if (inFlight.current !== null || loadedRevision === revisionRef.current) return
    revisionRef.current = loadedRevision
    setRevision(loadedRevision)
    savedRowsRef.current = new Map()
    setSavedRows(savedRowsRef.current)
    commitDrafts(EMPTY_DRAFTS)
    setResult(null)
  }, [loadedRevision, commitDrafts])

  const run = useCallback(async () => {
    if (inFlight.current !== null) return // the finished save re-arms the timer if more text came in meanwhile

    const sent = sendableInputs(itemsRef.current, draftsRef.current)
    const expectedRevision = revisionRef.current
    if (sent.length === 0 || expectedRevision === null) return

    const controller = new AbortController()
    inFlight.current = controller
    inFlightSentRef.current = new Map(sent.map((row) => [row.id, row]))
    setSaving(true)
    try {
      const result = await customsDeclarationService.updateGoodsItems(
        shipmentId,
        { expectedRevision, items: sent },
        controller.signal,
      )
      inFlightSentRef.current = new Map()
      revisionRef.current = result.revision
      setRevision(result.revision)
      const merged = new Map(savedRowsRef.current)
      for (const row of sent) merged.set(row.id, row)
      savedRowsRef.current = merged
      itemsRef.current = applySavedRows(loadedItemsRef.current, merged)
      setSavedRows(merged)
      commitDrafts(pruneSavedDrafts(draftsRef.current, sent))
      setResult('saved')
    } catch (error) {
      inFlightSentRef.current = new Map()
      const pruned = pruneUnchangedDrafts(draftsRef.current, itemsRef.current)
      if (pruned !== draftsRef.current) commitDrafts(pruned)
      const effect = goodsUpdateFailureEffect(error, t)
      if (effect.failed) setResult('failed')
      if (effect.toast || effect.reload) onFailureRef.current(effect)
    } finally {
      inFlight.current = null
      inFlightSentRef.current = new Map()
      setSaving(false)
    }
  }, [customsDeclarationService, shipmentId, t, commitDrafts])

  // Debounce: every draft change restarts the wait. A failed save is not retried until the next edit or `flush`.
  useEffect(() => {
    if (drafts.size === 0 || result === 'failed') return
    const timer = setTimeout(() => void run(), AUTOSAVE_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [drafts, result, run])

  // Unmounting abandons the wait and cancels the request; whatever was not confirmed is reloaded next time.
  useEffect(() => () => inFlight.current?.abort(), [])

  const changedCount = useMemo(() => changedItems(items, drafts).length, [items, drafts])
  const invalid = useMemo(() => hasInvalidDraft(items, drafts), [items, drafts])

  let status: GoodsSaveStatus = 'idle'
  if (saving) status = 'saving'
  else if (result === 'failed' && changedCount > 0) status = 'failed'
  else if (invalid) status = 'invalid'
  else if (changedCount > 0) status = 'unsaved'
  else if (result === 'saved') status = 'saved'
  const hasUnsaved = status === 'unsaved' || status === 'invalid' || status === 'saving' || status === 'failed'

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
      commitDrafts(setDraftField(draftsRef.current, current, field, value, inFlightSentRef.current))
    },
    [commitDrafts],
  )
  const flush = useCallback(() => void run(), [run])

  return { items, valueOf, isInvalid, setField, status, hasUnsaved, revision, flush }
}
