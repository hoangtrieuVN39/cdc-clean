import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '@/modules/customs-declaration'
import type { Translate } from '@/app/customs-declaration/i18n/i18n'

/** What the container does after a failed auto-save. Success is silent: the status indicator says it. */
export interface GoodsUpdateEffect {
  toast: { tone: 'error'; message: string } | null
  status: 'conflict' | 'failed' | 'cancelled'
}

const NO_EFFECT: GoodsUpdateEffect = { toast: null, status: 'cancelled' }

const errorEffect = (message: string, status: 'conflict' | 'failed' = 'failed'): GoodsUpdateEffect => ({
  toast: { tone: 'error', message },
  status,
})

/** VIEW MODEL: failed update → UI effect. Pure. */
export function goodsUpdateFailureEffect(error: unknown, t: Translate): GoodsUpdateEffect {
  // A cancelled request (unmount) is not a failure.
  if (error instanceof DOMException && error.name === 'AbortError') return NO_EFFECT
  if (error instanceof CustomsDeclarationRevisionConflictError) return errorEffect(t('goodsEditRevisionConflict'), 'conflict')
  if (error instanceof CustomsDeclarationValidationError) return errorEffect(t('validationIssue', { message: error.message }))
  return errorEffect(t('goodsEditFailed'))
}
