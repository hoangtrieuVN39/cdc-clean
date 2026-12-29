import {
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from '../../domain';
import type {
  GoodsImportRequest,
  GoodsImportResponse,
} from '../dto/goods-catalog.dto';
import type {
  CustomsDeclarationTelemetryErrorCode,
  CustomsDeclarationTelemetryPort,
} from '../ports/customs-declaration-telemetry.port';
import type {GoodsCatalogRepository} from '../ports/goods-catalog.repository';

function toTelemetryErrorCode(
  error: unknown,
): CustomsDeclarationTelemetryErrorCode {
  if (error instanceof CustomsDeclarationRevisionConflictError) {
    return 'REVISION_CONFLICT';
  }

  if (
    error instanceof CustomsDeclarationValidationError ||
    error instanceof CustomsDeclarationGoodsLimitExceededError
  ) {
    return 'VALIDATION_ERROR';
  }

  return 'UNKNOWN';
}

/**
 * Multi-port workflow use case:
 * 1. Deduplicates catalog item IDs.
 * 2. Runs the catalog import and records operation telemetry.
 */
export class ImportGoodsFromCatalogUseCase {
  constructor(
    private readonly repository: Pick<
      GoodsCatalogRepository,
      'importGoodsFromCatalog'
    >,
    private readonly telemetry: CustomsDeclarationTelemetryPort,
  ) {}

  async execute(
    shipmentId: string,
    input: GoodsImportRequest,
    signal?: AbortSignal,
  ): Promise<GoodsImportResponse> {
    signal?.throwIfAborted();

    const catalogItemIds = [...new Set(input.catalogItemIds)];

    const operation = this.telemetry.startGoodsCatalogImport({
      requestedCount: catalogItemIds.length,
    });

    try {
      const response = await this.repository.importGoodsFromCatalog(
        shipmentId,
        {
          catalogItemIds,
          position: input.position,
        },
        signal,
      );

      operation.succeeded({
        requestedCount: response.requested,
        addedCount: response.added,
        skippedCount: response.skippedDuplicates.length,
        notFoundCount: response.notFound.length,
      });

      return response;
    } catch (error) {
      operation.failed(toTelemetryErrorCode(error));

      throw error;
    }
  }
}
