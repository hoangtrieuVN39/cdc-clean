import {
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
  type GoodsImportResponse,
} from '@/modules/customs-declaration';
import type {Translate} from '@/app/customs-declaration/i18n/i18n';

/** Toast to show after clicking Add; the dialog closes on `success`. */
export interface GoodsImportResult {
  tone: 'success' | 'error';
  message: string;
}

const errorResult = (message: string): GoodsImportResult => ({
  tone: 'error',
  message,
});

/** Converts an import response into a toast. */
export function toImportSuccess(
  response: GoodsImportResponse,
  t: Translate,
): GoodsImportResult {
  const {added, skippedDuplicates, notFound} = response;
  if (added === 0 && skippedDuplicates.length === 0 && notFound.length > 0) {
    return errorResult(t('goodsImportNotFound', {count: notFound.length}));
  }

  return {tone: 'success', message: successMessage(response, t)};
}

function successMessage(response: GoodsImportResponse, t: Translate): string {
  const {added, skippedDuplicates, notFound, droppedFields} = response;

  const sentences = [
    skippedDuplicates.length > 0
      ? t('goodsImportSucceededWithSkipped', {
          added,
          skipped: skippedDuplicates.length,
        })
      : t('goodsImportSucceeded', {count: added}),
  ];

  if (notFound.length > 0) {
    sentences.push(t('goodsImportNotFound', {count: notFound.length}));
  }

  if (droppedFields.length > 0) {
    sentences.push(
      t('goodsImportDroppedFields', {count: droppedFields.length}),
    );
  }

  return sentences.join(' ');
}

/** Converts an import error into a toast, or `null` when the request was cancelled. */
export function toImportFailure(
  error: unknown,
  t: Translate,
): GoodsImportResult | null {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return null;
  }

  if (error instanceof CustomsDeclarationGoodsLimitExceededError) {
    return errorResult(t('goodsImportTooManyRows'));
  }

  if (error instanceof CustomsDeclarationRevisionConflictError) {
    return errorResult(t('goodsImportConflict'));
  }

  if (error instanceof CustomsDeclarationValidationError) {
    return errorResult(t('validationIssue', {message: error.message}));
  }

  return errorResult(t('goodsImportFailed'));
}
