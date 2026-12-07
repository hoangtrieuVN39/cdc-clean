import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { GoodsCatalogItem, GoodsCatalogService, ImportGoodsFromCatalogUseCase } from '@/modules/customs-declaration'
import { useCursorPages } from '@/shared/hooks/use-cursor-pages'
import { useDebouncedValue } from '@/shared/hooks/use-debounced-value'
import { useT } from '@/app/customs-declaration/i18n/i18n'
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
): GoodsCatalogImportState {
  const t = useT()
  const [search, setSearch] = useState('')
  const [activeTab, setActiveTab] = useState<GoodsCatalogTab>('ALL')
  const [selection, setSelection] = useState(EMPTY_SELECTION)
  const [importing, setImporting] = useState(false)
  const importController = useRef<AbortController | null>(null)

  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS)
  const query = debouncedSearch.trim()

  const catalog = useCursorPages(
    JSON.stringify([shipmentId, query]),
    useCallback(
      (cursor: string | undefined, signal: AbortSignal) =>
        goodsCatalogService.listCatalog(shipmentId, { q: query, cursor, limit: PAGE_SIZE }, signal),
      [goodsCatalogService, shipmentId, query],
    ),
  )
  const catalogItems = catalog.items
  const { loadMore, reset } = catalog

  // The repository decides what a refresh drops and says so; the reset below answers that one event.
  const reload = useCallback(() => goodsCatalogService.refresh(shipmentId), [goodsCatalogService, shipmentId])

  useEffect(
    () => goodsCatalogService.subscribe(shipmentId, (event) => {
      if (event === 'CATALOG_INVALIDATED') reset()
    }),
    [goodsCatalogService, shipmentId, reset],
  )
  // Pre-check rows already in the declaration as pages land; absorbing a row twice changes nothing.
  useEffect(() => {
    if (catalogItems.length > 0) setSelection((current) => absorbCatalogItems(current, catalogItems))
  }, [catalogItems])

  useEffect(() => () => importController.current?.abort(), [])

  const visibleItems = useMemo(
    () => visibleCatalogItems(catalogItems, selection, activeTab, debouncedSearch),
    [catalogItems, selection, activeTab, debouncedSearch],
  )

  const { selectedIds } = selection
  const normalizedRevision = expectedRevision?.trim() || null
  const submit = useCallback(async (): Promise<GoodsImportEffect> => {
    if (normalizedRevision === null) {
      return { toast: null, close: false }
    }
    const controller = new AbortController()
    importController.current = controller
    setImporting(true)
    let outcome: GoodsImportResult
    try {
      const result = await importGoods.execute(
        shipmentId,
        { expectedRevision: normalizedRevision, catalogItemIds: [...selectedIds] },
        controller.signal,
      )
      outcome = { status: 'success', result }
    } catch (error) {
      outcome = { status: 'failed', error }
    } finally {
      setImporting(false)
    }
    return goodsImportEffect(outcome, t)
  }, [importGoods, shipmentId, normalizedRevision, selectedIds, t])

  const toggleSelected = useCallback((id: string) => setSelection((current) => toggleId(current, id)), [])
  const toggleAll = useCallback((ids: string[]) => setSelection((current) => toggleAllIds(current, ids)), [])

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
    canImport: !importing && selectedIds.size > 0 && normalizedRevision !== null,
    submit,
  }
}
