// Composition contracts: DTOs, ports, application services and workflow use cases.

// DTOs
export type {
  GoodsItemPage,
  GoodsItemPageRequest,
  UpdateGoodsItemInput,
  UpdateGoodsItemsRequest,
} from './dto/customs-declaration.dto';

export type {
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogSkippedDuplicate,
  GoodsImportRequest,
  GoodsImportResponse,
} from './dto/goods-catalog.dto';

// Ports (implemented by infrastructure)
export type {
  CustomsDeclarationTelemetryPort,
  GoodsCatalogImportOperation,
} from './ports/customs-declaration-telemetry.port';
export type {CustomsDeclarationRepository} from './ports/customs-declaration.repository';
export type {
  CustomsDeclarationEvent,
  CustomsDeclarationEventListener,
} from './ports/customs-declaration-events.port';
export type {GoodsCatalogRepository} from './ports/goods-catalog.repository';

// Application services
export {CustomsDeclarationService} from './services/customs-declaration.service';
export {GoodsCatalogService} from './services/goods-catalog.service';

// Workflow use cases (multi-port orchestration)
export {ImportGoodsFromCatalogUseCase} from './use-cases/import-goods-from-catalog.use-case';
