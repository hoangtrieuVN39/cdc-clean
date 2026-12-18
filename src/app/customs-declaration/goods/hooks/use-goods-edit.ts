import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  isValidGoodsItemEditValue,
  normalizeGoodsItemEditValue,
  type CustomsDeclarationService,
  type GoodsImportResponse,
  type GoodsItem,
  type GoodsItemEditField,
  type UpdateGoodsItemInput,
} from '@/modules/customs-declaration'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { EMPTY_DRAFTS, EDITABLE_FIELDS, hasInvalidDraft, isDraftInvalid, setDraftField, type GoodsDrafts } from '../model/goods-edit-draft'
import { goodsUpdateFailureEffect, type GoodsUpdateEffect } from '../model/goods-update-effect'
import { getGoodsSaveStatus, type GoodsSaveStatus } from '../model/goods-save-status'

type RunImport = (revision: string, signal: AbortSignal) => Promise<GoodsImportResponse>

/** Not sent: an earlier write in the queue failed, the row is no longer loaded, or no revision is read yet. */
export class GoodsWriteSkippedError extends Error {}

export interface GoodsEditState {
  valueOf: (item: GoodsItem, field: GoodsItemEditField) => string
  isInvalid: (item: GoodsItem, field: GoodsItemEditField) => boolean
  setField: (item: GoodsItem, field: GoodsItemEditField, value: string) => void
  finishField: (item: GoodsItem, field: GoodsItemEditField) => void
  /** Runs an import in the write queue with the revision the queue holds; Platform checks it. */
  enqueueImport: (signal: AbortSignal, run: RunImport) => Promise<GoodsImportResponse>
  status: GoodsSaveStatus
  hasUnsaved: boolean
  missingDrafts: GoodsDrafts
  discardDraft: (rowId: string) => void
}

type AckedRows = ReadonlyMap<string, UpdateGoodsItemInput>
const NO_ROWS: AckedRows = new Map()

const cellKey = (id: string, field: GoodsItemEditField) => JSON.stringify([id, field])
const sameValue = (a: string | null | undefined, b: string | null | undefined) =>
  normalizeGoodsItemEditValue(a ?? '') === normalizeGoodsItemEditValue(b ?? '')
const ignore = () => undefined

function withoutField(drafts: GoodsDrafts, id: string, field: GoodsItemEditField): GoodsDrafts {
  const row = drafts.get(id)
  if (row?.[field] === undefined) return drafts
  const next = new Map(drafts)
  const remaining = { ...row }
  delete remaining[field]
  if (Object.keys(remaining).length === 0) next.delete(id)
  else next.set(id, remaining)
  return next
}

/**
 * Keeps typed text apart from saved rows and sends a cell when it is finished (blur / Enter).
 * Writes run one at a time; each sends the revision of the previous ACK, or of the latest read,
 * and Platform answers a stale one with a conflict. A failed write skips the writes queued behind it,
 * keeping their drafts, so the user retries them against the reloaded revision.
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
  const [acked, setAcked] = useState<AckedRows>(NO_ROWS)
  const [saving, setSaving] = useState(0)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)
  const draftsRef = useRef(drafts)
  const ackedRef = useRef(acked)
  const latest = useRef({ items, revision, onFailure })
  /** Revision of the last ACK in the queue; null means "use the latest read". */
  const head = useRef<string | null>(null)
  /** Revisions this queue sent or was given; a read outside them is someone else's change. */
  const known = useRef(new Set<string>())
  const readGeneration = useRef(0)
  const failureEpoch = useRef(0)
  const tail = useRef<Promise<void> | null>(null)
  const queued = useRef(0)
  const editVersion = useRef(new Map<string, number>())
  const sentVersion = useRef(new Map<string, number>())
  const pendingCells = useRef(new Map<string, number>())
  const lifetime = useRef<AbortController | null>(null)

  useLayoutEffect(() => {
    latest.current = { items, revision, onFailure }
  }, [items, revision, onFailure])

  useLayoutEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => controller.abort()
  }, [])

  const commitDrafts = useCallback((next: GoodsDrafts) => {
    if (draftsRef.current === next) return
    draftsRef.current = next
    setDrafts(next)
  }, [])

  const commitAcked = useCallback((next: AckedRows) => {
    if (ackedRef.current === next) return
    ackedRef.current = next
    setAcked(next)
  }, [])

  useEffect(() => {
    if (queued.current === 0) head.current = null
    if (revision === null || known.current.has(revision)) return
    // Someone else's revision: its rows are the truth, so our acknowledged overlays step aside.
    known.current = new Set([revision])
    readGeneration.current += 1
    commitAcked(NO_ROWS)
  }, [revision, commitAcked])

  const enqueue = useCallback(<T,>(
    signal: AbortSignal,
    run: (expected: string) => Promise<T>,
    ackRevision: (value: T) => string | null,
  ): Promise<T> => {
    const epoch = failureEpoch.current
    queued.current += 1
    const execute = async () => {
      signal.throwIfAborted()
      const expected = head.current ?? latest.current.revision
      if (epoch !== failureEpoch.current || expected === null) throw new GoodsWriteSkippedError()
      known.current.add(expected)
      try {
        const value = await run(expected)
        const next = ackRevision(value)
        if (next !== null) {
          head.current = next
          known.current.add(next)
        }
        return value
      } catch (error) {
        if (!signal.aborted) {
          failureEpoch.current += 1
          head.current = null
        }
        throw error
      }
    }
    const previous = tail.current
    const operation = previous === null ? execute() : previous.then(execute)
    const settled = operation.then(ignore, ignore)
    tail.current = settled
    void settled.then(() => {
      queued.current -= 1
      if (tail.current === settled) tail.current = null
    })
    return operation
  }, [])

  const enqueueImport = useCallback((signal: AbortSignal, run: RunImport) =>
    enqueue(signal, (expected) => run(expected, signal), (value) => value.customsDeclaration.revision), [enqueue])

  const valueOf = useCallback((item: GoodsItem, field: GoodsItemEditField) =>
    drafts.get(item.id)?.[field] ?? ((acked.get(item.id) ?? item)[field] ?? ''), [drafts, acked])
  const isInvalid = useCallback((item: GoodsItem, field: GoodsItemEditField) => isDraftInvalid(drafts, item, field), [drafts])

  const setField = useCallback((item: GoodsItem, field: GoodsItemEditField, value: string) => {
    const key = cellKey(item.id, field)
    editVersion.current.set(key, (editVersion.current.get(key) ?? 0) + 1)
    const base = ackedRef.current.get(item.id) ?? item
    setResult(null)
    commitDrafts(setDraftField(draftsRef.current, base, field, value, (pendingCells.current.get(key) ?? 0) > 0))
  }, [commitDrafts])

  const discardDraft = useCallback((rowId: string) => {
    if (!draftsRef.current.has(rowId)) return
    for (const field of EDITABLE_FIELDS) {
      const key = cellKey(rowId, field)
      editVersion.current.set(key, (editVersion.current.get(key) ?? 0) + 1)
    }
    const next = new Map(draftsRef.current)
    next.delete(rowId)
    commitDrafts(next)
  }, [commitDrafts])

  const finishField = useCallback((item: GoodsItem, field: GoodsItemEditField) => {
    const key = cellKey(item.id, field)
    const typed = draftsRef.current.get(item.id)?.[field]
    const signal = lifetime.current?.signal
    const version = editVersion.current.get(key) ?? 0
    if (typed === undefined || !signal || !isValidGoodsItemEditValue(field, typed) || sentVersion.current.get(key) === version) return

    const value = normalizeGoodsItemEditValue(typed)
    const generation = readGeneration.current
    sentVersion.current.set(key, version)
    pendingCells.current.set(key, (pendingCells.current.get(key) ?? 0) + 1)
    setSaving((count) => count + 1)

    void enqueue(signal, async (expected) => {
      const loaded = latest.current.items.find((row) => row.id === item.id)
      if (!loaded) throw new GoodsWriteSkippedError()
      const base = ackedRef.current.get(item.id) ?? loaded
      if (sameValue(base[field], value)) return null
      const row: UpdateGoodsItemInput = {
        id: item.id, itemCode: base.itemCode, hsCode: base.hsCode, description: base.description, [field]: value,
      }
      const response = await customsDeclarationService.updateGoodsItems(shipmentId, { expectedRevision: expected, items: [row] }, signal)
      signal.throwIfAborted()
      return { revision: response.revision, row }
    }, (outcome) => outcome?.revision ?? null).then((outcome) => {
      // A read of someone else's revision arrived meanwhile: its rows win over this ACK's overlay.
      if (outcome && generation === readGeneration.current) {
        commitAcked(new Map(ackedRef.current).set(outcome.row.id, outcome.row))
      }
      if ((editVersion.current.get(key) ?? 0) === version) commitDrafts(withoutField(draftsRef.current, item.id, field))
      setResult('saved')
    }, (error: unknown) => {
      if (sentVersion.current.get(key) === version) sentVersion.current.delete(key)
      if (signal.aborted || draftsRef.current.get(item.id)?.[field] === undefined) return
      setResult('failed')
      if (error instanceof GoodsWriteSkippedError) return
      const effect = goodsUpdateFailureEffect(error, t)
      if (effect.toast) latest.current.onFailure(effect)
    }).finally(() => {
      const left = (pendingCells.current.get(key) ?? 1) - 1
      if (left === 0) pendingCells.current.delete(key)
      else pendingCells.current.set(key, left)
      if (!signal.aborted) setSaving((count) => count - 1)
    })
  }, [commitAcked, commitDrafts, customsDeclarationService, enqueue, shipmentId, t])

  const invalid = useMemo(() => hasInvalidDraft(items, drafts), [items, drafts])
  const missingDrafts = useMemo(() => {
    if (drafts.size === 0) return EMPTY_DRAFTS
    const visible = new Set(items.map((item) => item.id))
    return new Map([...drafts].filter(([id]) => !visible.has(id)))
  }, [items, drafts])
  const { status, hasUnsaved } = getGoodsSaveStatus(saving > 0, result, invalid, drafts.size)

  useEffect(() => {
    if (!hasUnsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [hasUnsaved])

  return { valueOf, isInvalid, setField, finishField, enqueueImport, status, hasUnsaved, missingDrafts, discardDraft }
}
