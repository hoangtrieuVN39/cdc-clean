import {describe, expect, it} from 'vitest';

import {
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
  type GoodsImportResponse,
} from '@/modules/customs-declaration';
import {createTranslator} from '@/app/customs-declaration/i18n/i18n';

import {
  toImportFailure,
  toImportSuccess,
  type GoodsImportResult,
} from './goods-import-result';

const t = createTranslator();

function imported(overrides: Partial<GoodsImportResponse>): GoodsImportResult {
  const response: GoodsImportResponse = {
    requested: 1,
    added: 1,
    skippedDuplicates: [],
    notFound: [],
    droppedFields: [],
    ...overrides,
  };

  return toImportSuccess(response, t);
}

const failed = (error: unknown) => toImportFailure(error, t);

describe('goods import result', () => {
  it.each<[string, GoodsImportResult, string]>([
    [
      'a plain addition',
      imported({added: 3}),
      'Đã thêm 3 dòng hàng vào tờ khai.',
    ],
    [
      'an addition with skipped duplicates',
      imported({
        added: 1,
        skippedDuplicates: [
          {catalogItemId: 'a', name: 'A', matchedGoodsItemIds: ['g']},
        ],
      }),
      'Đã thêm 1 dòng hàng, bỏ qua 1 mặt hàng đã có sẵn trong tờ khai.',
    ],
    [
      'an addition with missing items and dropped fields',
      imported({
        added: 3,
        notFound: ['x'],
        droppedFields: [
          {catalogItemId: 'a', field: 'unit1Code', reason: 'UNIT_NOT_MAPPED'},
          {catalogItemId: 'a', field: 'unit2Code', reason: 'UNIT_NOT_MAPPED'},
        ],
      }),
      'Đã thêm 3 dòng hàng vào tờ khai. Không tìm thấy 1 mặt hàng. 2 ô dữ liệu bị bỏ, cần kiểm tra lại.',
    ],
  ])('returns a success toast for %s', (_label, result, message) => {
    expect(result).toEqual({tone: 'success', message});
  });

  it.each<[string, GoodsImportResult | null, string]>([
    [
      'nothing but missing items',
      imported({added: 0, notFound: ['x']}),
      'Không tìm thấy 1 mặt hàng.',
    ],
    [
      'the goods limit',
      failed(new CustomsDeclarationGoodsLimitExceededError()),
      'Vượt quá số dòng tối đa cho phép.',
    ],
    [
      'a revision conflict',
      failed(new CustomsDeclarationRevisionConflictError()),
      'Tờ khai đã thay đổi trên hệ thống nên vừa được tải lại. Hãy kiểm tra lựa chọn rồi bấm Thêm lại.',
    ],
    [
      'a validation error',
      failed(new CustomsDeclarationValidationError('HS sai')),
      'Dữ liệu không hợp lệ: HS sai',
    ],
    [
      'any other failure',
      failed(new Error('boom')),
      'Không import được từ danh mục. Vui lòng thử lại.',
    ],
  ])('returns an error toast for %s', (_label, result, message) => {
    expect(result).toEqual({tone: 'error', message});
  });

  it('returns nothing for a cancelled request', () => {
    expect(failed(new DOMException('aborted', 'AbortError'))).toBeNull();
  });
});
