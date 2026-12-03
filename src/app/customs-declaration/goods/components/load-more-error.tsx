'use client'

import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'

/** Under a table whose next page failed: the loaded rows stay, this offers the retry. */
export function LoadMoreError({ onRetry }: { onRetry: () => void }) {
  const t = useT()
  return (
    <div role="alert" className="flex items-center justify-between gap-2 px-3 py-1.5" style={{ color: COLOR.orange }}>
      <p className="text-xs">{t('goodsLoadMoreFailed')}</p>
      <button
        type="button"
        onClick={onRetry}
        className="cursor-pointer rounded-lg border px-3 py-1 text-xs font-bold"
        style={{ borderColor: COLOR.orange }}
      >
        {t('retry')}
      </button>
    </div>
  )
}
