import {
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '../../domain'
import type { GoodsImportRequest, GoodsImportResponse } from '../dto/goods-catalog.dto'
import type {
  CustomsDeclarationTelemetryErrorCode,
  CustomsDeclarationTelemetryPort,
} from '../ports/customs-declaration-telemetry.port'
import type { GoodsCatalogRepository } from '../ports/goods-catalog.repository'

function telemetryErrorCode(error: unknown): CustomsDeclarationTelemetryErrorCode {
  if (error instanceof CustomsDeclarationRevisionConflictError) return 'REVISION_CONFLICT'
  if (error instanceof CustomsDeclarationValidationError || error instanceof CustomsDeclarationGoodsLimitExceededError) {
    return 'VALIDATION_ERROR'
  }
  return 'UNKNOWN'
}

/**
 * Multi-port workflow use case:
 * 1. Validates that the caller provided a non-empty declaration revision.
 * 2. Deduplicates catalog item IDs.
 * 3. Runs the catalog import and records operation telemetry.
 */
export class ImportGoodsFromCatalogUseCase {
  constructor(
    private readonly repository: Pick<GoodsCatalogRepository, 'importGoodsFromCatalog'>,
    private readonly telemetry: CustomsDeclarationTelemetryPort,
  ) { }

  async execute(shipmentId: string, request: GoodsImportRequest, signal?: AbortSignal): Promise<GoodsImportResponse> {
    // validate expectedRevision
    const expectedRevision = request.expectedRevision.trim()
    if (!expectedRevision) {
      throw new CustomsDeclarationValidationError('Declaration revision is required before importing goods')
    }
    signal?.throwIfAborted()

    // dedup catalog item
    const catalogItemIds = [...new Set(request.catalogItemIds)]

    // define telemetry
    const operation = this.telemetry.startGoodsCatalogImport({ requestedCount: catalogItemIds.length })

    try {
      // runs the catalog import
      const response = await this.repository.importGoodsFromCatalog(
        shipmentId,
        {
          expectedRevision,
          catalogItemIds,
          position: request.position,
        },
        signal,
      )

      // record
      operation.succeeded({
        requestedCount: response.requested,
        addedCount: response.added,
        skippedCount: response.skippedDuplicates.length,
        notFoundCount: response.notFound.length,
      })
      return response
    } catch (error) {
      operation.failed(telemetryErrorCode(error))
      throw error
    }
  }
}
