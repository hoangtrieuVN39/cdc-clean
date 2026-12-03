import { describe, expect, it } from 'vitest'

import {
  CustomsDeclaration,
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
  type GoodsImportResponse,
} from '@/modules/customs-declaration'
import { createTranslator } from '@/app/customs-declaration/i18n/i18n'

import { goodsImportEffect, type GoodsImportResult } from './goods-import-effect'

const t = createTranslator()

function imported(overrides: Partial<GoodsImportResponse>): GoodsImportResult {
  const result: GoodsImportResponse = {
    customsDeclaration: new CustomsDeclaration({ id: 'd', revision: '2', shipmentId: 's' }),
    requested: 1,
    added: 1,
    skippedDuplicates: [],
    notFound: [],
    droppedFields: [],
    ...overrides,
  }
  return { status: 'success', result }
}

const failed = (error: unknown): GoodsImportResult => ({ status: 'failed', error })

describe('goodsImportEffect', () => {
  it.each<[string, GoodsImportResult, string]>([
    ['a plain addition', imported({ added: 3 }), 'Đã thêm 3 dòng hàng vào tờ khai.'],
    [
      'an addition with skipped duplicates',
      imported({ added: 1, skippedDuplicates: [{ catalogItemId: 'a', name: 'A', matchedGoodsItemIds: ['g'] }] }),
      'Đã thêm 1 dòng hàng, bỏ qua 1 mặt hàng đã có sẵn trong tờ khai.',
    ],
    ['nothing added', imported({ added: 0, notFound: ['x'] }), 'Đã thêm 0 dòng hàng vào tờ khai.'],
  ])('closes with one success toast for %s', (_label, outcome, message) => {
    expect(goodsImportEffect(outcome, t)).toEqual({ toast: { tone: 'success', message }, close: true, reloadCatalog: false })
  })

  it.each<[string, GoodsImportResult, string]>([
    ['the goods limit', failed(new CustomsDeclarationGoodsLimitExceededError()), 'Vượt quá số dòng tối đa cho phép.'],
    ['a validation error', failed(new CustomsDeclarationValidationError('HS sai')), 'Dữ liệu không hợp lệ: HS sai'],
    ['any other failure', failed(new Error('boom')), 'Không import được từ danh mục. Vui lòng thử lại.'],
  ])('keeps the dialog open with one error toast for %s', (_label, outcome, message) => {
    expect(goodsImportEffect(outcome, t)).toEqual({ toast: { tone: 'error', message }, close: false, reloadCatalog: false })
  })

  it('reloads the catalogue after a revision conflict', () => {
    expect(goodsImportEffect(failed(new CustomsDeclarationRevisionConflictError()), t)).toEqual({
      toast: { tone: 'error', message: 'Tờ khai vừa được cập nhật ở nơi khác. Đã tải lại, vui lòng thử lại.' },
      close: false,
      reloadCatalog: true,
    })
  })

  it('does nothing for a cancelled request', () => {
    expect(goodsImportEffect(failed(new DOMException('aborted', 'AbortError')), t)).toEqual({
      toast: null,
      close: false,
      reloadCatalog: false,
    })
  })
})
