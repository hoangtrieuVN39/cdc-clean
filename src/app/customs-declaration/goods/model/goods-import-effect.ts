import {
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
  type GoodsImportResponse,
} from '@/modules/customs-declaration'
import { isSuccess, type Result } from '@/shared/services/result'
import type { Translate } from '@/app/customs-declaration/i18n/i18n'

export type GoodsImportResult = Result<GoodsImportResponse>

/** What the container does after a submit. At most one message per outcome. */
export interface GoodsImportEffect {
  toast: { tone: 'success' | 'error'; message: string } | null
  close: boolean
}

const NO_EFFECT: GoodsImportEffect = { toast: null, close: false }

const errorEffect = (message: string): GoodsImportEffect => ({
  toast: { tone: 'error', message },
  close: false,
})

function successMessage(result: GoodsImportResponse, t: Translate): string {
  const skipped = result.skippedDuplicates.length
  if (skipped > 0) return t('goodsImportSucceededWithSkipped', { added: result.added, skipped })
  // Nothing added still closes with a toast: the spec forbids a silent no-op.
  return t('goodsImportSucceeded', { count: result.added })
}

function failureEffect(error: unknown, t: Translate): GoodsImportEffect {
  // A cancelled request (dialog closed, newer submit) is not a failure.
  if (error instanceof DOMException && error.name === 'AbortError') return NO_EFFECT
  // The declaration reloads behind the dialog; which rows are on it may have moved too.
  if (error instanceof CustomsDeclarationRevisionConflictError) return errorEffect(t('goodsImportRevisionConflict'))
  if (error instanceof CustomsDeclarationGoodsLimitExceededError) return errorEffect(t('goodsImportTooManyRows'))
  if (error instanceof CustomsDeclarationValidationError) return errorEffect(t('validationIssue', { message: error.message }))
  return errorEffect(t('goodsImportFailed'))
}

/** VIEW MODEL: import result → UI effect. Pure. */
export function goodsImportEffect(result: GoodsImportResult, t: Translate): GoodsImportEffect {
  if (!isSuccess(result)) return failureEffect(result.error, t)
  return { toast: { tone: 'success', message: successMessage(result.result, t) }, close: true }
}
