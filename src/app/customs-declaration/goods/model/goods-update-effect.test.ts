import { describe, expect, it } from 'vitest'

import { CustomsDeclarationRevisionConflictError, CustomsDeclarationValidationError } from '@/modules/customs-declaration'
import { createTranslator } from '@/app/customs-declaration/i18n/i18n'

import { goodsUpdateFailureEffect } from './goods-update-effect'

const t = createTranslator()

describe('goodsUpdateFailureEffect', () => {
  it('reloads on a revision conflict', () => {
    expect(goodsUpdateFailureEffect(new CustomsDeclarationRevisionConflictError(), t)).toMatchObject({
      toast: { tone: 'error' },
      reload: true,
      failed: false,
    })
  })

  it('keeps the drafts and offers a retry on a validation or unknown error', () => {
    expect(goodsUpdateFailureEffect(new CustomsDeclarationValidationError('HS sai'), t)).toEqual({
      toast: { tone: 'error', message: 'Dữ liệu không hợp lệ: HS sai' },
      reload: false,
      failed: true,
    })
    expect(goodsUpdateFailureEffect(new Error('boom'), t)).toMatchObject({ reload: false, failed: true })
  })

  it('stays silent for an aborted request', () => {
    expect(goodsUpdateFailureEffect(new DOMException('aborted', 'AbortError'), t)).toEqual({ toast: null, reload: false, failed: false })
  })
})
