'use client'

import { ListPlus } from '@logiup/icons'
import type { ReactNode } from 'react'

import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'

import { GoodsSaveIndicator, type GoodsSaveIndicatorProps } from './goods-save-indicator'
import { GoodsTable, type GoodsTableProps } from './goods-table'

interface GoodsSectionProps extends GoodsTableProps {
  /** Opening the catalogue needs the declaration's revision, so it waits for the first load; unsaved edits hold it back too. */
  canImport: boolean
  onOpenImport: () => void
  /** The import dialog, rendered by the container when it is open. */
  importDialog: ReactNode
  saveStatus: GoodsSaveIndicatorProps
}

/** "Danh sách hàng hóa" card: title, the import button, the auto-save status and the goods grid. */
export function GoodsSection({ canImport, onOpenImport, importDialog, saveStatus, ...table }: GoodsSectionProps) {
  const t = useT()
  return (
    <section className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-[0_2px_4px_0_rgba(0,0,0,0.1)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{t('goodsSectionTitle')}</h2>
        <button
          type="button"
          onClick={onOpenImport}
          disabled={!canImport}
          className="flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          style={{ backgroundColor: COLOR.tableHeader }}
        >
          <ListPlus className="size-4" aria-hidden="true" />
          {t('goodsImportButton')}
        </button>
      </div>
      <GoodsSaveIndicator {...saveStatus} />
      <GoodsTable {...table} />
      {importDialog}
    </section>
  )
}
