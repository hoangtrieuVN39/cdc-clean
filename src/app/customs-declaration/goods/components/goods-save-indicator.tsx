'use client'

import { useT, type MessageKey } from '@/app/customs-declaration/i18n/i18n'
import { COLOR } from '@/shared/ui/design-tokens'

import type { GoodsSaveStatus } from '../model/goods-save-status'

interface GoodsSaveIndicatorProps {
  status: GoodsSaveStatus
  onRetry: () => void
}

const SAVE_STATUS_MESSAGE_KEY: Record<Exclude<GoodsSaveStatus, 'idle'>, MessageKey> = {
  unsaved: 'goodsSaveUnsaved',
  invalid: 'goodsSaveInvalid',
  saving: 'goodsSaveSaving',
  saved: 'goodsSaveSaved',
  failed: 'goodsSaveFailed',
}

/** Auto-save status above the table; hidden while there is nothing to report. */
export function GoodsSaveIndicator({ status, onRetry }: GoodsSaveIndicatorProps) {
  const t = useT()
  if (status === 'idle') {
    return null
  }
  const isErrorStatus = status === 'failed' || status === 'invalid'
  return (
    <div role="status" className="flex items-center gap-2 text-[13px]" style={{ color: isErrorStatus ? COLOR.orange : COLOR.grey }}>
      <span>{t(SAVE_STATUS_MESSAGE_KEY[status])}</span>
      {status === 'failed' && (
        <button type="button" onClick={onRetry} className="cursor-pointer font-bold underline">
          {t('retry')}
        </button>
      )}
    </div>
  )
}
