// Composition contracts: DTOs, ports, application services and workflow use cases.

// DTOs
export type {
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemInput,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from './dto/customs-declaration.dto'

export type {
  GoodsCatalogDroppedField,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogSkippedDuplicate,
  GoodsImportInput,
  GoodsImportRequest,
  GoodsImportResponse,
} from './dto/goods-catalog.dto'

// Ports (implemented by infrastructure)
export type {
  CustomsDeclarationTelemetryErrorCode,
  CustomsDeclarationTelemetryPort,
  GoodsCatalogImportOperation,
} from './ports/customs-declaration-telemetry.port'
export type {
  CustomsDeclarationEvent,
  CustomsDeclarationEventListener,
  CustomsDeclarationEventSource,
} from './ports/customs-declaration-events.port'
export type { CustomsDeclarationRepository } from './ports/customs-declaration.repository'
export type { GoodsCatalogRepository } from './ports/goods-catalog.repository'

// Application services
export { CustomsDeclarationService } from './services/customs-declaration.service'
export { GoodsCatalogService } from './services/goods-catalog.service'

// Workflow use cases (multi-port orchestration)
export { ImportGoodsFromCatalogUseCase } from './use-cases/import-goods-from-catalog.use-case'
