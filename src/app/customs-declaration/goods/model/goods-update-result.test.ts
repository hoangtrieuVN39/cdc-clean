import {describe, expect, it} from 'vitest';

import {
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '@/modules/customs-declaration';
import {createTranslator} from '@/app/customs-declaration/i18n/i18n';

import {
  toGoodsEditFailureMessage,
  type GoodsEditFailure,
} from './goods-update-result';

const message = (failure: GoodsEditFailure) =>
  toGoodsEditFailureMessage(failure, createTranslator());

const saveFailed = (error: unknown) => message({reason: 'saveFailed', error});

describe('toGoodsEditFailureMessage', () => {
  it('names the validation issue and falls back to a general message', () => {
    expect(saveFailed(new CustomsDeclarationValidationError('HS sai'))).toBe(
      'Dữ liệu không hợp lệ: HS sai',
    );

    expect(saveFailed(new CustomsDeclarationRevisionConflictError())).toBe(
      'Tờ khai đã thay đổi trên hệ thống nên vừa được tải lại. Hãy kiểm tra phần chưa lưu (nếu còn) rồi bấm Thử lại.',
    );

    expect(saveFailed(new Error('boom'))).toBe(
      'Không lưu được thay đổi. Vui lòng thử lại.',
    );
  });

  it('says why edits were left unsaved', () => {
    expect(message({reason: 'leftUnsaved'})).toBe(
      'Có thay đổi chưa được lưu ở tờ khai vừa rời.',
    );

    expect(message({reason: 'rowsGone'})).toBe(
      'Có dòng bạn đang sửa không còn trong tờ khai.',
    );

    expect(message({reason: 'invalidRows'})).toBe(
      'Dòng có mã HS chưa đủ 6–12 chữ số sẽ chưa được lưu.',
    );

    expect(message({reason: 'typedMeanwhile'})).toBe(
      'Phần bạn vừa sửa thêm chưa được lưu. Vui lòng thử lại.',
    );
  });
});
