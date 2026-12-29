import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '@/modules/customs-declaration';
import type {MessageKey, Translate} from '@/app/customs-declaration/i18n/i18n';

/** Why some edits are not saved; the UI turns it into a message. */
export type GoodsEditFailure =
  | {reason: 'saveFailed'; error: unknown}
  | {reason: 'leftUnsaved' | 'rowsGone' | 'invalidRows' | 'typedMeanwhile'};

const UNSAVED_MESSAGE_KEY: Record<
  Exclude<GoodsEditFailure['reason'], 'saveFailed'>,
  MessageKey
> = {
  leftUnsaved: 'goodsEditLeftUnsaved',
  rowsGone: 'goodsEditRowsGone',
  invalidRows: 'goodsSaveInvalid',
  typedMeanwhile: 'goodsSaveTypedMeanwhile',
};

/** Converts an edit failure into the message shown to the user. */
export function toGoodsEditFailureMessage(
  failure: GoodsEditFailure,
  t: Translate,
): string {
  if (failure.reason !== 'saveFailed') {
    return t(UNSAVED_MESSAGE_KEY[failure.reason]);
  }

  const {error} = failure;

  if (error instanceof CustomsDeclarationValidationError) {
    return t('validationIssue', {message: error.message});
  }

  if (error instanceof CustomsDeclarationRevisionConflictError) {
    return t('goodsEditConflict');
  }

  return t('goodsEditFailed');
}
