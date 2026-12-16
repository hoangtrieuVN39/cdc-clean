'use client'

import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { useGoods } from '../hooks/use-goods'

/** Under a table whose next page failed: the loaded rows stay, this offers the retry. */
export function LoadMoreError() {
  const t = useT()
  const { loadMore } = useGoods()
  return (
    <div role="alert" className="flex items-center justify-between gap-2 px-3 py-1.5" style={{ color: COLOR.orange }}>
      <p className="text-xs">{t('goodsLoadMoreFailed')}</p>
      <button
        type="button"
        onClick={loadMore}
        className="cursor-pointer rounded-lg border px-3 py-1 text-xs font-bold"
        style={{ borderColor: COLOR.orange }}
      >
        {t('retry')}
      </button>
    </div>
  )
}
