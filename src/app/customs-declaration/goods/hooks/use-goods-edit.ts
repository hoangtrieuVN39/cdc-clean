import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  CustomsDeclarationRevisionConflictError,
  isValidGoodsItemEditValue,
  normalizeGoodsItemEditValue,
  type CustomsDeclarationService,
  type GoodsImportResponse,
  type GoodsItem,
  type GoodsItemEditField,
  type UpdateGoodsItemInput,
} from '@/modules/customs-declaration'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import {
  EMPTY_DRAFTS,
  EDITABLE_FIELDS,
  hasInvalidDraft,
  isDraftInvalid,
  setDraftField,
  type GoodsDrafts,
} from '../model/goods-edit-draft'
import { goodsUpdateFailureEffect, type GoodsUpdateEffect } from '../model/goods-update-effect'
import { getGoodsSaveStatus, GoodsSaveStatus } from '../model/goods-save-status'

type RunImport = (revision: string, signal: AbortSignal) => Promise<GoodsImportResponse>

/** No request left the client; the user can try again after the current reads pair. */
export class GoodsWriteProofPendingError extends Error {}

/** The server acknowledged an older revision after the screen observed a newer one. */
export class GoodsStaleWriteAcknowledgementError extends Error {}

export interface GoodsEditState {
  valueOf: (item: GoodsItem, field: GoodsItemEditField) => string
  isInvalid: (item: GoodsItem, field: GoodsItemEditField) => boolean
  setField: (item: GoodsItem, field: GoodsItemEditField, value: string) => void
  finishField: (item: GoodsItem, field: GoodsItemEditField) => void
  enqueueImport: (revision: string, signal: AbortSignal, run: RunImport) => Promise<GoodsImportResponse>
  status: GoodsSaveStatus
  hasUnsaved: boolean
  missingDrafts: GoodsDrafts
  discardDraft: (rowId: string) => void
}

interface WriteSession {
  revision: string | null
  /** Revisions originating in this session, including the initial read. Never populated from a refetch. */
  ownRevisions: Set<string>
  confirmed: Map<string, UpdateGoodsItemInput>
  failed: boolean
  staleAcknowledgement: boolean
}

function newSession(revision: string | null): WriteSession {
  return { revision, ownRevisions: new Set(revision === null ? [] : [revision]), confirmed: new Map(), failed: false, staleAcknowledgement: false }
}

const cellKey = (id: string, field: GoodsItemEditField) => JSON.stringify([id, field])

interface CellDraft {
  batch: WriteSession
  base: GoodsItem
}

/** Keeps typed text separate from confirmed rows, and sends only from a completed edit or an import click. */
export function useGoodsEdit(
  customsDeclarationService: Pick<CustomsDeclarationService, 'updateGoodsItems'>,
  shipmentId: string,
  revision: string | null,
  items: readonly GoodsItem[],
  onFailure: (effect: GoodsUpdateEffect) => void,
  writeRevision: string | null = revision,
): GoodsEditState {
  const t = useT()
  const [drafts, setDrafts] = useState<GoodsDrafts>(EMPTY_DRAFTS)
  const [saving, setSaving] = useState(0)
  const [result, setResult] = useState<'saved' | 'failed' | null>(null)
  const draftsRef = useRef(drafts)
  const snapshot = useRef({ items, revision, onFailure, writeRevision })
  const lastWriteRevision = useRef(writeRevision)
  const session = useRef<WriteSession | null>(null)
  const draftSessions = useRef(new Map<string, CellDraft>())
  const pending = useRef(new Map<string, Set<CellDraft>>())
  const discardGeneration = useRef(new Map<string, number>())
  const writeTail = useRef<Promise<void> | null>(null)
  const [confirmed, setConfirmed] = useState<{ batch: WriteSession; rows: ReadonlyMap<string, UpdateGoodsItemInput> } | null>(null)
  const lifetime = useRef<AbortController | null>(null)

  useLayoutEffect(() => {
    snapshot.current = { items, revision, onFailure, writeRevision }
    if (writeRevision !== null) lastWriteRevision.current = writeRevision
  }, [items, revision, onFailure, writeRevision])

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

  const discardDraft = useCallback((rowId: string) => {
    if (!draftsRef.current.has(rowId)) return
    discardGeneration.current.set(rowId, (discardGeneration.current.get(rowId) ?? 0) + 1)
    for (const field of EDITABLE_FIELDS) draftSessions.current.delete(cellKey(rowId, field))
    const next = new Map(draftsRef.current)
    next.delete(rowId)
    commitDrafts(next)
  }, [commitDrafts])

  const currentSession = useCallback((loaded: string | null) => {
    if (loaded === null) return newSession(null)
    const current = session.current
    if (current && !current.failed && current.ownRevisions.has(loaded)) return current
    const next = newSession(loaded)
    session.current = next
    return next
  }, [])

  const enqueue = useCallback(<T,>(
    batch: WriteSession,
    requested: string,
    signal: AbortSignal,
    run: (expected: string) => Promise<T>,
    writeRevision: (value: T) => string,
  ): Promise<T> => {
    const execute = async () => {
      signal.throwIfAborted()
      const loaded = snapshot.current.writeRevision
      if (batch.failed || !batch.ownRevisions.has(requested) ||
        (loaded !== null && !batch.ownRevisions.has(loaded)) || batch.revision === null) {
        batch.failed = true
        throw new CustomsDeclarationRevisionConflictError()
      }
      if (loaded === null) throw new GoodsWriteProofPendingError()
      try {
        const response = await run(batch.revision)
        signal.throwIfAborted()
        batch.revision = writeRevision(response)
        batch.ownRevisions.add(batch.revision)
        return response
      } catch (error) {
        if (error instanceof GoodsStaleWriteAcknowledgementError) batch.staleAcknowledgement = true
        else batch.failed = true
        throw error
      }
    }

    // Even a fresh session waits for the outstanding write from a previous session.
    const previous = writeTail.current
    const operation = previous === null ? execute() : previous.then(execute)
    const settled = operation.then(() => undefined, () => undefined)
    writeTail.current = settled
    void settled.then(() => {
      if (writeTail.current === settled) writeTail.current = null
    })
    return operation
  }, [])
  const enqueueImport = useCallback((requested: string, signal: AbortSignal, run: RunImport) => {
    const batch = currentSession(requested)
    return enqueue(batch, requested, signal, (expected) => run(expected, signal), (value) => value.customsDeclaration.revision)
  }, [currentSession, enqueue])

  // Keep acknowledged row values for older drafts from this write session, even after the read catches up.
  const overlays = confirmed && revision !== null && confirmed.batch.ownRevisions.has(revision) &&
    writeRevision !== confirmed.batch.revision ? confirmed.rows : null
  const valueOf = useCallback((item: GoodsItem, field: GoodsItemEditField) =>
    drafts.get(item.id)?.[field] ?? ((overlays?.get(item.id) ?? item)[field] ?? ''), [drafts, overlays])
  const isInvalid = useCallback((item: GoodsItem, field: GoodsItemEditField) => isDraftInvalid(drafts, item, field), [drafts])

  const setField = useCallback((item: GoodsItem, field: GoodsItemEditField, value: string) => {
    const { writeRevision: loaded } = snapshot.current
    const key = cellKey(item.id, field)
    const previous = draftSessions.current.get(key)
    const batch = previous?.batch ?? currentSession(loaded ?? lastWriteRevision.current)
    const hasPendingWrite = pending.current.has(key)
    const accepted = batch.failed ? undefined : batch.confirmed.get(item.id)
    const next = setDraftField(draftsRef.current, accepted ?? item, field, value, hasPendingWrite)
    if (next.get(item.id)?.[field] === undefined) draftSessions.current.delete(key)
    else if (next.get(item.id)?.[field] !== draftsRef.current.get(item.id)?.[field]) {
      draftSessions.current.set(key, { batch, base: previous?.base ?? item })
    }
    if (!batch.failed) setResult(null)
    commitDrafts(next)
  }, [commitDrafts, currentSession])

  const finishField = useCallback((item: GoodsItem, field: GoodsItemEditField) => {
    const key = cellKey(item.id, field)
    const typed = draftsRef.current.get(item.id)?.[field]
    const draft = draftSessions.current.get(key)
    const signal = lifetime.current?.signal
    if (typed === undefined || !draft || draft.batch.failed || !signal ||
        pending.current.get(key)?.has(draft) || !isValidGoodsItemEditValue(field, typed)) return
    const writable = snapshot.current.writeRevision
    const activeDraft = writable !== null && draft.batch.staleAcknowledgement && !draft.batch.ownRevisions.has(writable)
      ? { batch: currentSession(writable), base: draft.base }
      : draft
    if (activeDraft !== draft) draftSessions.current.set(key, activeDraft)
    const { batch, base: original } = activeDraft
    const requested = batch.revision
    if (snapshot.current.writeRevision === null) return
    if (requested === null) {
      batch.failed = true
      setResult('failed')
      snapshot.current.onFailure(goodsUpdateFailureEffect(new CustomsDeclarationRevisionConflictError(), t))
      return
    }

    const discardedAt = discardGeneration.current.get(item.id)
    const discarded = () => discardGeneration.current.get(item.id) !== discardedAt
    const operations = pending.current.get(key) ?? new Set<CellDraft>()
    operations.add(activeDraft)
    pending.current.set(key, operations)
    setSaving((count) => count + 1)
    const value = normalizeGoodsItemEditValue(typed)
    void enqueue(batch, requested, signal, async (expected) => {
      if (discarded()) return { revision: expected }
      const loaded = snapshot.current.items.find((row) => row.id === item.id)
      if (!loaded) throw new CustomsDeclarationRevisionConflictError()
      const base = batch.confirmed.get(item.id) ?? original
      if (base[field] === value) return { revision: expected }
      const row: UpdateGoodsItemInput = {
        id: loaded.id, itemCode: base.itemCode, hsCode: base.hsCode, description: base.description, [field]: value,
      }
      const response = await customsDeclarationService.updateGoodsItems(shipmentId, { expectedRevision: expected, items: [row] }, signal)
      signal.throwIfAborted()
      const observed = snapshot.current.revision
      if (observed !== null && !batch.ownRevisions.has(observed) && observed !== response.revision) {
        throw new GoodsStaleWriteAcknowledgementError()
      }
      batch.confirmed.set(row.id, row)
      return response
    }, (response) => response.revision).then(() => {
      if (draftSessions.current.get(key) === activeDraft) {
        draftSessions.current.delete(key)
        const next = new Map(draftsRef.current)
        const remaining = { ...next.get(item.id) }
        delete remaining[field]
        if (Object.keys(remaining).length === 0) next.delete(item.id)
        else next.set(item.id, remaining)
        commitDrafts(next)
      }
      setConfirmed({ batch, rows: new Map(batch.confirmed) })
      if (!discarded()) setResult('saved')
    }, (error: unknown) => {
      if (signal.aborted || discarded() ||
          error instanceof GoodsWriteProofPendingError || error instanceof GoodsStaleWriteAcknowledgementError) return
      setResult('failed')
      const effect = goodsUpdateFailureEffect(error, t)
      if (effect.toast) snapshot.current.onFailure(effect)
    }).finally(() => {
      operations.delete(activeDraft)
      if (operations.size === 0) pending.current.delete(key)
      if (!signal.aborted) setSaving((count) => count - 1)
    })
  }, [commitDrafts, customsDeclarationService, enqueue, shipmentId, t])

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
