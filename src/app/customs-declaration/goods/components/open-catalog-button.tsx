'use client'

import { ListPlus } from '@logiup/icons'

import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'

import { useGoods } from '../hooks/use-goods'

/** Opens the catalogue once a declaration revision is loaded. Submissions share the edit queue. */
export function OpenCatalogButton({ onOpen }: { onOpen: () => void }) {
  const t = useT()
  const { revision } = useGoods()
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={revision === null}
      className="flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
      style={{ backgroundColor: COLOR.tableHeader }}
    >
      <ListPlus className="size-4" aria-hidden="true" />
      {t('goodsImportButton')}
    </button>
  )
}
