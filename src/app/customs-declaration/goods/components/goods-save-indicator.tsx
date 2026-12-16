'use client'

import { useT, type MessageKey } from '@/app/customs-declaration/i18n/i18n'
import { COLOR } from '@/shared/ui/design-tokens'

import { useGoods } from '../hooks/use-goods'
import type { GoodsSaveStatus } from '../model/goods-save-status'

const MESSAGE: Record<Exclude<GoodsSaveStatus, 'idle'>, MessageKey> = {
  unsaved: 'goodsSaveUnsaved',
  invalid: 'goodsSaveInvalid',
  saving: 'goodsSaveSaving',
  saved: 'goodsSaveSaved',
  failed: 'goodsSaveFailed',
}

/** Save status above the table; hidden while there is nothing to report. */
export function GoodsSaveIndicator() {
  const t = useT()
  const { status, error, reload } = useGoods()
  if (status === 'idle' && error === null) return null
  const problem = error !== null || status === 'failed' || status === 'invalid'
  return (
    <div role="status" className="flex items-center gap-2 text-[13px]" style={{ color: problem ? COLOR.orange : COLOR.grey }}>
      <span>{error !== null ? t('goodsRefreshFailed') : status === 'idle' ? '' : t(MESSAGE[status])}</span>
      {(status === 'failed' || error !== null) && (
        <button type="button" onClick={reload} className="cursor-pointer font-bold underline">
          {t('goodsReloadBeforeEdit')}
        </button>
      )}
    </div>
  )
}
