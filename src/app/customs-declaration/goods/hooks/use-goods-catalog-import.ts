import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationUnavailableError,
  type GoodsCatalogItem,
  type GoodsCatalogService,
  type ImportGoodsFromCatalogUseCase,
} from '@/modules/customs-declaration'
import { useCursorPages } from '@/shared/hooks/use-cursor-pages'
import { useDebouncedValue } from '@/shared/hooks/use-debounced-value'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import type { GoodsEditState } from './use-goods-edit'
import {
  absorbCatalogItems,
  EMPTY_SELECTION,
  sameIds,
  toggleAll as toggleAllIds,
  toggleId,
  visibleCatalogItems,
  type GoodsCatalogSelection,
  type GoodsCatalogTab,
} from '../model/goods-catalog-selection'
import { goodsImportEffect, type GoodsImportEffect, type GoodsImportResult } from '../model/goods-import-effect'

const SEARCH_DEBOUNCE_MS = 300
const PAGE_SIZE = 50
const NOTHING: GoodsImportEffect = { toast: null, close: false }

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
 * page by page; when the repository says it moved, the search loads again and the selection stays.
 * The import runs in the goods write queue, and Platform checks its revision.
 */
export function useGoodsCatalogImport(
  goodsCatalogService: Pick<GoodsCatalogService, 'listCatalog' | 'refresh' | 'subscribe'>,
  importGoods: Pick<ImportGoodsFromCatalogUseCase, 'execute'>,
  shipmentId: string,
  revision: string | null,
  enqueueImport: GoodsEditState['enqueueImport'],
  unconfirmedImports?: Set<string>,
): GoodsCatalogImportState {
  const t = useT()
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<GoodsCatalogTab>('ALL')
  const [selection, setSelection] = useState(EMPTY_SELECTION)
  const [importing, setImporting] = useState(false)
  const [reopenedAfterUnconfirmed] = useState(() => unconfirmedImports?.has(shipmentId) ?? false)
  const importController = useRef<AbortController | null>(null)
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS)
  const query = debouncedSearch.trim()
  const settled = search.trim() === query

  const catalog = useCursorPages(
    JSON.stringify([shipmentId, query]),
    useCallback(
      (cursor: string | undefined, signal: AbortSignal) =>
        goodsCatalogService.listCatalog(shipmentId, { q: query, cursor, limit: PAGE_SIZE }, signal),
      [goodsCatalogService, shipmentId, query],
    ),
  )
  const { items: catalogItems, loadMore, reset } = catalog

  // The repository decides what a refresh drops and says so; the reset below answers that event.
  const reload = useCallback(() => goodsCatalogService.refresh(shipmentId), [goodsCatalogService, shipmentId])

  useEffect(
    () => goodsCatalogService.subscribe(shipmentId, (event) => {
      if (event === 'CATALOG_INVALIDATED') reset()
    }),
    [goodsCatalogService, shipmentId, reset],
  )
  useEffect(() => {
    if (reopenedAfterUnconfirmed) reload()
  }, [reopenedAfterUnconfirmed, reload])
  useEffect(() => () => importController.current?.abort(), [])

  useEffect(() => {
    if (catalogItems.length > 0) setSelection((current) => absorbCatalogItems(current, catalogItems))
  }, [catalogItems])

  const visibleItems = useMemo(
    () => visibleCatalogItems(catalogItems, selection, activeTab, debouncedSearch),
    [catalogItems, selection, activeTab, debouncedSearch],
  )
  const { selectedIds } = selection

  const submit = useCallback(async (): Promise<GoodsImportEffect> => {
    if (!settled || revision === null || selectedIds.size === 0 || importController.current !== null) return NOTHING
    const controller = new AbortController()
    importController.current = controller
    setImporting(true)
    let outcome: GoodsImportResult
    try {
      const catalogItemIds = [...selectedIds]
      const result = await enqueueImport(controller.signal, (expectedRevision, signal) => {
        unconfirmedImports?.add(shipmentId)
        return importGoods.execute(shipmentId, { expectedRevision, catalogItemIds }, signal)
      })
      controller.signal.throwIfAborted()
      unconfirmedImports?.delete(shipmentId)
      outcome = { status: 'success', result }
    } catch (error) {
      // Which rows are on the declaration may have moved: show the catalogue as Platform has it now.
      if (!controller.signal.aborted &&
        (error instanceof CustomsDeclarationRevisionConflictError || error instanceof CustomsDeclarationUnavailableError)) {
        reload()
      }
      outcome = { status: 'failed', error }
    } finally {
      importController.current = null
      if (!controller.signal.aborted) setImporting(false)
    }
    return goodsImportEffect(outcome, t)
  }, [settled, revision, selectedIds, enqueueImport, unconfirmedImports, shipmentId, importGoods, reload, t])

  const reselect = useCallback((ids: string[], toggle: (current: GoodsCatalogSelection, ids: string[]) => GoodsCatalogSelection) => {
    if (importController.current || !settled) return
    setSelection((current) => {
      const loaded = ids.filter((id) => current.known.has(id))
      return loaded.length > 0 ? toggle(current, loaded) : current
    })
  }, [settled])
  const toggleSelected = useCallback((id: string) => reselect([id], (current, ids) => toggleId(current, ids[0])), [reselect])
  const toggleAll = useCallback((ids: string[]) => reselect(ids, toggleAllIds), [reselect])

  return {
    loading: activeTab !== 'SELECTED' && catalog.loading,
    loadError: catalog.error,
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
    canImport: !importing && settled && selectedIds.size > 0 && revision !== null,
    submit,
  }
}
