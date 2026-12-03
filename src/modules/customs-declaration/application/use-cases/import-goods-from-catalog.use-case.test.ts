import { describe, expect, it, vi } from 'vitest'

import {
  CustomsDeclaration,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '../../domain'
import type { GoodsImportResponse } from '../dto/goods-catalog.dto'
import type { CustomsDeclarationTelemetryPort } from '../ports/customs-declaration-telemetry.port'
import type { GoodsCatalogRepository } from '../ports/goods-catalog.repository'
import { ImportGoodsFromCatalogUseCase } from './import-goods-from-catalog.use-case'

function makeDeclaration(revision = '3') {
  return new CustomsDeclaration({ id: 'decl-1', shipmentId: 'shipment-1', revision })
}

function makeResponse(revision = '4'): GoodsImportResponse {
  return {
    customsDeclaration: makeDeclaration(revision),
    requested: 2,
    added: 1,
    skippedDuplicates: [{ catalogItemId: 'cat-2', name: 'Item 2', matchedGoodsItemIds: ['g-1'] }],
    notFound: [],
    droppedFields: [],
  }
}

function createHarness() {
  const succeeded = vi.fn()
  const failed = vi.fn()
  const startGoodsCatalogImport = vi.fn(() => ({ succeeded, failed }))
  const telemetry: CustomsDeclarationTelemetryPort = { startGoodsCatalogImport }

  const importGoodsFromCatalog = vi.fn<GoodsCatalogRepository['importGoodsFromCatalog']>(async () => makeResponse('10'))

  const useCase = new ImportGoodsFromCatalogUseCase({ importGoodsFromCatalog }, telemetry)

  return { useCase, importGoodsFromCatalog, startGoodsCatalogImport, succeeded, failed }
}

describe('ImportGoodsFromCatalogUseCase', () => {
  it('deduplicates catalogItemIds, uses provided expectedRevision, and records telemetry', async () => {
    const { useCase, importGoodsFromCatalog, startGoodsCatalogImport, succeeded, failed } = createHarness()

    const result = await useCase.execute('shipment-1', {
      expectedRevision: '4',
      catalogItemIds: ['cat-1', 'cat-2', 'cat-1'],
    })
    expect(importGoodsFromCatalog).toHaveBeenCalledWith(
      'shipment-1',
      { expectedRevision: '4', catalogItemIds: ['cat-1', 'cat-2'], position: undefined },
      undefined,
    )
    expect(startGoodsCatalogImport).toHaveBeenCalledWith({ requestedCount: 2 })
    expect(succeeded).toHaveBeenCalledWith({
      requestedCount: 2,
      addedCount: 1,
      skippedCount: 1,
      notFoundCount: 0,
    })
    expect(failed).not.toHaveBeenCalled()
    expect(result.customsDeclaration.revision).toBe('10')
  })

  it('rejects a blank expectedRevision without calling the repository or telemetry', async () => {
    const { useCase, importGoodsFromCatalog, startGoodsCatalogImport } = createHarness()

    await expect(
      useCase.execute('shipment-1', {
        expectedRevision: '   ',
        catalogItemIds: ['cat-1'],
      }),
    ).rejects.toBeInstanceOf(CustomsDeclarationValidationError)
    expect(importGoodsFromCatalog).not.toHaveBeenCalled()
    expect(startGoodsCatalogImport).not.toHaveBeenCalled()
  })

  it('does not import when signal is already aborted and forwards signal otherwise', async () => {
    const { useCase, importGoodsFromCatalog, startGoodsCatalogImport } = createHarness()
    const controller = new AbortController()
    const abort = new DOMException('Cancelled', 'AbortError')
    controller.abort(abort)

    await expect(
      useCase.execute('shipment-1', { expectedRevision: '4', catalogItemIds: ['cat-1'] }, controller.signal),
    ).rejects.toBe(abort)
    expect(importGoodsFromCatalog).not.toHaveBeenCalled()
    expect(startGoodsCatalogImport).not.toHaveBeenCalled()

    const activeController = new AbortController()
    await useCase.execute('shipment-1', { expectedRevision: '4', catalogItemIds: ['cat-1'] }, activeController.signal)
    expect(importGoodsFromCatalog).toHaveBeenCalledWith(
      'shipment-1',
      { expectedRevision: '4', catalogItemIds: ['cat-1'], position: undefined },
      activeController.signal,
    )
  })
  it('records mapped telemetry error codes and rethrows failures', async () => {
    const { useCase, importGoodsFromCatalog, failed } = createHarness()
    importGoodsFromCatalog.mockRejectedValueOnce(new CustomsDeclarationRevisionConflictError())

    await expect(
      useCase.execute('shipment-1', { expectedRevision: '4', catalogItemIds: ['cat-1'] }),
    ).rejects.toBeInstanceOf(CustomsDeclarationRevisionConflictError)
    expect(failed).toHaveBeenCalledWith('REVISION_CONFLICT')

    importGoodsFromCatalog.mockRejectedValueOnce(new CustomsDeclarationValidationError('Invalid'))
    await expect(
      useCase.execute('shipment-1', { expectedRevision: '4', catalogItemIds: ['cat-1'] }),
    ).rejects.toBeInstanceOf(CustomsDeclarationValidationError)
    expect(failed).toHaveBeenLastCalledWith('VALIDATION_ERROR')
  })
})
