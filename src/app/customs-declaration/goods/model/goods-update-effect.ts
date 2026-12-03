import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '@/modules/customs-declaration'
import type { Translate } from '@/app/customs-declaration/i18n/i18n'

/** What the container does after a failed auto-save. Success is silent: the status indicator says it. */
export interface GoodsUpdateEffect {
  toast: { tone: 'error'; message: string } | null
  /** The declaration changed elsewhere: drop the drafts and reload it. */
  reload: boolean
  /** The status indicator should show a failure the user can retry. */
  failed: boolean
}

const NO_EFFECT: GoodsUpdateEffect = { toast: null, reload: false, failed: false }

const errorEffect = (message: string, reload = false): GoodsUpdateEffect => ({
  toast: { tone: 'error', message },
  reload,
  failed: !reload,
})

/** VIEW MODEL: failed update → UI effect. Pure. */
export function goodsUpdateFailureEffect(error: unknown, t: Translate): GoodsUpdateEffect {
  // A cancelled request (unmount) is not a failure.
  if (error instanceof DOMException && error.name === 'AbortError') return NO_EFFECT
  // Someone else changed the declaration; the typed text may no longer fit, so start over from the reloaded rows.
  if (error instanceof CustomsDeclarationRevisionConflictError) return errorEffect(t('goodsEditRevisionConflict'), true)
  if (error instanceof CustomsDeclarationValidationError) return errorEffect(t('validationIssue', { message: error.message }))
  return errorEffect(t('goodsEditFailed'))
}
