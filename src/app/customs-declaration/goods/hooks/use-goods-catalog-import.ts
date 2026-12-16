import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationUnavailableError,
  type GoodsCatalogItem,
  type GoodsCatalogService,
  type ImportGoodsFromCatalogUseCase,
} from '@/modules/customs-declaration'
import { useCursorPages, type CursorPage } from '@/shared/hooks/use-cursor-pages'
import { useDebouncedValue } from '@/shared/hooks/use-debounced-value'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { GoodsWriteProofPendingError, type GoodsEditState } from './use-goods-edit'
import {
  absorbCatalogItems,
  EMPTY_SELECTION,
  sameIds,
  toggleAll as toggleAllIds,
  toggleId,
  visibleCatalogItems,
  type GoodsCatalogTab,
} from '../model/goods-catalog-selection'
import {
  goodsImportEffect,
  type GoodsImportEffect,
  type GoodsImportResult,
} from '../model/goods-import-effect'

const SEARCH_DEBOUNCE_MS = 300
const PAGE_SIZE = 50

export interface GoodsCatalogImportState {
  /** First page of the current search; never on "Đã chọn", which lists rows already loaded. */
  loading: boolean
  loadError: unknown
  loadingMore: boolean
  loadMoreError: unknown
  /** Off on "Đã chọn": that tab lists selected rows already seen, not the next page. */
  hasMore: boolean
  loadMore: () => void
  reload: () => void
  search: string
  setSearch: (value: string) => void
  activeTab: GoodsCatalogTab
  setActiveTab: (tab: GoodsCatalogTab) => void
  visibleItems: GoodsCatalogItem[]
  selectedIds: ReadonlySet<string>
  toggleSelected: (id: string) => void
  toggleAll: (ids: string[]) => void
  /** The selection differs from the pre-checked rows loaded so far. */
  hasUnsavedChanges: boolean
  importing: boolean
  /** True once a declaration revision is loaded, at least one item is selected, and no import is in flight. */
  canImport: boolean
  /** Imports the selection and returns the outcome for the dialog. */
  submit: () => Promise<GoodsImportEffect>
}

/**
 * HOOK: state of the "Nhập danh sách hàng hóa" dialog. The catalogue is searched by Platform and loaded
 * page by page; when the repository says its markers may have moved, the search loads again.
 */
export function useGoodsCatalogImport(
  goodsCatalogService: Pick<GoodsCatalogService, 'listCatalog' | 'refresh' | 'subscribe'>,
  importGoods: Pick<ImportGoodsFromCatalogUseCase, 'execute'>,
  shipmentId: string,
  expectedRevision: string | null,
  enqueueImport: GoodsEditState['enqueueImport'],
  unconfirmedImports?: Set<string>,
): GoodsCatalogImportState {
  const t = useT()
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<GoodsCatalogTab>('ALL')
  const [selection, setSelection] = useState(EMPTY_SELECTION)
  const [importing, setImporting] = useState(false)
  const [reopenedAfterUnconfirmed] = useState(() => unconfirmedImports?.has(shipmentId) ?? false)
  const [reviewGeneration, setReviewGeneration] = useState<number | null>(() => reopenedAfterUnconfirmed ? 1 : null)
  const generation = useRef(0)
  const reviewLock = useRef(reviewGeneration)
  const pendingRefresh = useRef(false)
  const [refreshGeneration, setRefreshGeneration] = useState(0)
  const normalizedRevision = expectedRevision?.trim() || null
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS)
  const query = debouncedSearch.trim()
  const selectionRef = useRef(selection)
  const revisionRef = useRef(normalizedRevision)
  const lastRevision = useRef(normalizedRevision)
  const searchRef = useRef(search)
  const queryRef = useRef(query)
  const pageProof = useRef(new WeakMap<CursorPage<GoodsCatalogItem>, {
    generation: number
    revision: string | null
    query: string
  }>())
  const seen = useRef(new Set<string>())
  const importController = useRef<AbortController | null>(null)

  const catalog = useCursorPages(
    JSON.stringify([shipmentId, query]),
    useCallback(
      async (cursor: string | undefined, signal: AbortSignal) => {
        const proof = { generation: generation.current, revision: lastRevision.current, query }
        const page = { ...await goodsCatalogService.listCatalog(shipmentId, { q: query, cursor, limit: PAGE_SIZE }, signal) }
        pageProof.current.set(page, proof)
        return page
      },
      [goodsCatalogService, shipmentId, query],
    ),
  )
  const catalogItems = catalog.items
  const { loadMore, reset } = catalog

  // The repository decides what a refresh drops and says so; the reset below answers that one event.
  const reload = useCallback(() => goodsCatalogService.refresh(shipmentId), [goodsCatalogService, shipmentId])

  useLayoutEffect(
    () => goodsCatalogService.subscribe(shipmentId, (event) => {
      if (event === 'CATALOG_INVALIDATED') {
        generation.current++
        seen.current.clear()
        if (selectionRef.current.selectedIds.size || importController.current || reviewLock.current !== null) {
          reviewLock.current = generation.current
          setReviewGeneration(generation.current)
        }
        pendingRefresh.current = true
        setRefreshGeneration(generation.current)
      }
    }),
    [goodsCatalogService, shipmentId],
  )
  useLayoutEffect(() => {
    selectionRef.current = selection
    revisionRef.current = normalizedRevision
    searchRef.current = search
    queryRef.current = query
    // A temporary gap in goods proof is not a new declaration revision.
    if (normalizedRevision !== null && normalizedRevision !== lastRevision.current) {
      lastRevision.current = normalizedRevision
      if (!pendingRefresh.current) reload()
    }
  }, [selection, normalizedRevision, search, query, reload])
  useEffect(() => {
    if (pendingRefresh.current && normalizedRevision !== null) {
      pendingRefresh.current = false
      reset()
    }
  }, [refreshGeneration, normalizedRevision, reset])
  useEffect(() => {
    if (reopenedAfterUnconfirmed) reload()
  }, [reopenedAfterUnconfirmed, reload])

  useLayoutEffect(() => () => importController.current?.abort(), [])

  const visibleItems = useMemo(
    () => visibleCatalogItems(catalogItems, selection, activeTab, debouncedSearch),
    [catalogItems, selection, activeTab, debouncedSearch],
  )

  const { selectedIds } = selection
  const needsReview = reviewGeneration !== null
  const pagesProven = catalog.pages !== null && catalog.pages.every((page) => {
    const proof = pageProof.current.get(page)
    return proof?.generation === generation.current && proof.revision === normalizedRevision && proof.query === query
  })
  const catalogFresh = search.trim() === query && !catalog.refreshing && !catalog.refreshError && pagesProven
  const reviewReady = needsReview && catalogFresh && generation.current >= reviewGeneration
  const selectionProven = [...selectedIds].every((id) => seen.current.has(id))

  // Selections may span searches, but every ID must come from a page of this revision/generation.
  useEffect(() => {
    if (!pagesProven || catalogItems.length === 0) return
    for (const item of catalogItems) seen.current.add(item.id)
    setSelection((current) => absorbCatalogItems(current, catalogItems))
  }, [catalogItems, pagesProven])
  const submit = useCallback(async (): Promise<GoodsImportEffect> => {
    if (!catalogFresh || !selectionProven || reviewLock.current !== null || normalizedRevision === null ||
        selectedIds.size === 0 || importController.current !== null) {
      return { toast: null, close: false }
    }
    const controller = new AbortController()
    const beforeImport = generation.current
    importController.current = controller
    setImporting(true)
    let outcome: GoodsImportResult
    try {
      const catalogItemIds = [...selectedIds]
      const result = await enqueueImport(normalizedRevision, controller.signal, (revision, signal) => {
        signal.throwIfAborted()
        if (generation.current !== beforeImport || reviewLock.current !== null ||
            searchRef.current.trim() !== query || queryRef.current !== query ||
            revisionRef.current !== normalizedRevision || revision !== normalizedRevision ||
            catalogItemIds.some((id) => !seen.current.has(id))) {
          throw new CustomsDeclarationRevisionConflictError()
        }
        unconfirmedImports?.add(shipmentId)
        return importGoods.execute(shipmentId, { expectedRevision: revision, catalogItemIds }, signal)
      })
      controller.signal.throwIfAborted()
      unconfirmedImports?.delete(shipmentId)
      outcome = { status: 'success', result }
    } catch (error) {
      // Nothing was transmitted. Keep the selection for an explicit retry if the same proof returns.
      if (error instanceof GoodsWriteProofPendingError) return { toast: null, close: false }
      if (!controller.signal.aborted &&
        (error instanceof CustomsDeclarationRevisionConflictError || error instanceof CustomsDeclarationUnavailableError)) {
        if (generation.current === beforeImport) reload()
        reviewLock.current = generation.current
        setReviewGeneration(generation.current)
      }
      outcome = { status: 'failed', error }
    } finally {
      importController.current = null
      if (!controller.signal.aborted) setImporting(false)
    }
    return goodsImportEffect(outcome, t)
  }, [enqueueImport, importGoods, catalogFresh, selectionProven, shipmentId, normalizedRevision, selectedIds, t, reload, query, unconfirmedImports])

  const reselect = useCallback((ids: string[], toggle: (current: typeof selection, ids: string[]) => typeof selection) => {
    if (importController.current || !catalogFresh) return
    if (!needsReview && reviewLock.current === null) {
      const proven = ids.filter((id) => seen.current.has(id))
      if (proven.length) setSelection((current) => toggle(current, proven))
      return
    }
    if (!reviewReady || reviewLock.current !== reviewGeneration) return
    const fresh = new Set(catalogItems.map((item) => item.id))
    const visibleIds = ids.filter((id) => fresh.has(id))
    if (visibleIds.length === 0) return
    setSelection((current) => {
      const toggled = toggle(current, visibleIds)
      return { ...toggled, selectedIds: new Set(visibleIds.filter(id => toggled.selectedIds.has(id))) }
    })
    reviewLock.current = null
    setReviewGeneration(null)
  }, [catalogFresh, needsReview, reviewReady, reviewGeneration, catalogItems])
  const toggleSelected = useCallback((id: string) => {
    reselect([id], (current, ids) => toggleId(current, ids[0]))
  }, [reselect])
  const toggleAll = useCallback((ids: string[]) => {
    reselect(ids, toggleAllIds)
  }, [reselect])

  return {
    loading: activeTab !== 'SELECTED' && catalog.loading,
    loadError: needsReview ? catalog.refreshError : catalog.error,
    loadingMore: catalog.loadingMore,
    loadMoreError: catalog.loadMoreError,
    hasMore: activeTab !== 'SELECTED' && catalog.hasMore,
    loadMore,
    reload,
    search,
    setSearch,
    activeTab,
    setActiveTab,
    visibleItems,
    selectedIds,
    toggleSelected,
    toggleAll,
    hasUnsavedChanges: !sameIds(selectedIds, selection.initialIds),
    importing,
    canImport: !importing && catalogFresh && selectionProven && !needsReview && selectedIds.size > 0 && normalizedRevision !== null,
    submit,
  }
}
