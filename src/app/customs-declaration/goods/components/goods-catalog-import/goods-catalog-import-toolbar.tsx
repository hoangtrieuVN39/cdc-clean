'use client'

import { RefreshCw, Search } from '@logiup/icons'
import { Input } from '@logiup/ui'

import { COLOR } from '@/shared/ui/design-tokens'
import { useT, type MessageKey } from '@/app/customs-declaration/i18n/i18n'
import { GOODS_CATALOG_TABS, type GoodsCatalogTab } from '../../model/goods-catalog-selection'

const TAB_LABEL: Record<GoodsCatalogTab, MessageKey> = {
  ALL: 'goodsImportTabAll',
  SELECTED: 'goodsImportTabSelected',
  UNSELECTED: 'goodsImportTabUnselected',
}

interface GoodsCatalogImportToolbarProps {
  search: string
  onSearchChange: (value: string) => void
  activeTab: GoodsCatalogTab
  onTabChange: (tab: GoodsCatalogTab) => void
  loading: boolean
  onReload: () => void
}

/** Catalogue label, search box, "Tất cả / Đã chọn / Chưa chọn" switcher and reload button. */
export function GoodsCatalogImportToolbar({
  search,
  onSearchChange,
  activeTab,
  onTabChange,
  loading,
  onReload,
}: GoodsCatalogImportToolbarProps) {
  const t = useT()
  return (
    <div className="mt-[10px] flex flex-wrap items-center justify-between gap-3 px-1 py-[6px]">
      <span className="pl-2 text-sm font-semibold" style={{ color: COLOR.grey }}>
        {t('goodsImportCatalogLabel')}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-[330px] shrink-0">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('goodsImportSearchPlaceholder')}
            aria-label={t('goodsImportSearchPlaceholder')}
            className="h-[1.875rem] w-full truncate rounded-[6px] border-border bg-background pl-9 text-xs"
          />
        </div>
        <div
          role="tablist"
          className="flex h-[30px] w-[224px] shrink-0 items-center justify-between rounded-[0.3125rem] border border-border bg-card p-[6px]"
        >
          {GOODS_CATALOG_TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={activeTab === tab}
              onClick={() => onTabChange(tab)}
              className={`h-[25px] cursor-pointer rounded-[0.3125rem] px-2 py-1.5 text-xs whitespace-nowrap transition-colors ${activeTab === tab ? 'font-bold' : 'font-medium'}`}
              style={
                activeTab === tab
                  ? { backgroundColor: COLOR.tableHeader, color: COLOR.onTableHeader }
                  : { color: COLOR.grey }
              }
            >
              {t(TAB_LABEL[tab])}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onReload}
          disabled={loading}
          title={t('goodsImportReload')}
          aria-label={t('goodsImportReload')}
          className="mr-1.5 flex shrink-0 cursor-pointer items-center justify-center rounded p-1 transition-colors hover:bg-[var(--muted-foreground)]/10 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw className={`size-[1.125rem] ${loading ? 'animate-spin' : ''}`} style={{ color: COLOR.grey }} />
        </button>
      </div>
    </div>
  )
}
