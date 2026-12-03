import { describe, expect, it } from 'vitest'

import { shouldUseCustomsDeclarationMock } from './wiring'

describe('customs declaration DI', () => {
  it('serves the mock only when asked for and never in production', () => {
    expect(shouldUseCustomsDeclarationMock({ mockRequested: true, mode: 'development' })).toBe(true)
    expect(shouldUseCustomsDeclarationMock({ mockRequested: true, mode: 'production' })).toBe(false)
    expect(shouldUseCustomsDeclarationMock({ mockRequested: false, mode: 'development' })).toBe(false)
  })
})
