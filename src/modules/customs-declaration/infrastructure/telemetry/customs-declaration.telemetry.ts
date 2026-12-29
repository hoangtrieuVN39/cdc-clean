import type { Analytics, AnalyticsProperties } from '@/lib/infrastructure/analytics'
import type { Clock } from '@/lib/infrastructure/clock'
import type { IdGenerator } from '@/lib/infrastructure/id-generator'

import type {
  CustomsDeclarationTelemetryPort,
  GoodsCatalogImportOperation,
} from '../../application'

export class CustomsDeclarationTelemetry implements CustomsDeclarationTelemetryPort {
  private analytics: Analytics
  private clock: Clock
  private idGenerator: IdGenerator

  constructor(analytics: Analytics, clock: Clock, idGenerator: IdGenerator) {
    this.analytics = analytics
    this.clock = clock
    this.idGenerator = idGenerator
  }

  startGoodsCatalogImport({ requestedCount }: { requestedCount: number }): GoodsCatalogImportOperation {
    const operationId = this.idGenerator.next()
    const startedAt = this.clock.now()
    const getDurationMs = () => this.clock.now() - startedAt
    this.capture('customs_goods_catalog_import_started', { requested_count: requestedCount, operation_id: operationId })
    return {
      succeeded: (counts) =>
        this.capture('customs_goods_catalog_import_succeeded',
          {
            requested_count: counts.requestedCount,
            added_count: counts.addedCount,
            skipped_count: counts.skippedCount,
            not_found_count: counts.notFoundCount,
            duration_ms: getDurationMs(),
            operation_id: operationId,
          }),
      failed: (errorCode) =>
        this.capture('customs_goods_catalog_import_failed',
          {
            error_code: errorCode,
            duration_ms: getDurationMs(),
            operation_id: operationId,
          }),
    }
  }

  private capture(event: string, properties: AnalyticsProperties): void {
    try {
      this.analytics.capture(event, properties)
    } catch {
      // A failing analytics provider must never break the customs flow.
    }
  }
}
