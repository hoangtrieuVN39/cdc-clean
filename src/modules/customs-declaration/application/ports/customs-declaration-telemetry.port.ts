export type CustomsDeclarationTelemetryErrorCode = 'REVISION_CONFLICT' | 'VALIDATION_ERROR' | 'UNKNOWN'

export interface GoodsCatalogImportOperation {
  succeeded(counts: {
    requestedCount: number
    addedCount: number
    skippedCount: number
    notFoundCount: number
  }): void
  failed(errorCode: CustomsDeclarationTelemetryErrorCode): void
}

export interface CustomsDeclarationTelemetryPort {
  startGoodsCatalogImport(input: { requestedCount: number }): GoodsCatalogImportOperation
}
