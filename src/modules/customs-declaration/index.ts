// Public API of the customs-declaration module. Repositories, wiring helpers, and internal DTOs stay internal.

// Entities the UI renders and calls
export { CustomsDeclaration, GoodsCatalogItem, GoodsItem } from './domain'

// Policies the UI applies while editing
export { isValidGoodsItemEditValue, normalizeGoodsItemEditValue, type GoodsItemEditField } from './domain'

// Errors the UI tells apart
export {
  CustomsDeclarationNotFoundError,
  CustomsDeclarationUnavailableError,
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from './domain'

export type {
  CustomsDeclarationEvent,
  CustomsDeclarationEventListener,
  CustomsDeclarationService,
  GoodsCatalogService,
  ImportGoodsFromCatalogUseCase,
} from './application'

export {
  createCustomsDeclarationModules,
  type CustomsDeclarationDiOptions,
  type RuntimeMode,
} from './di/wiring'
export {
  CUSTOMS_DECLARATION_SERVICE,
  GOODS_CATALOG_SERVICE,
  IMPORT_GOODS_FROM_CATALOG_USE_CASE,
} from './di/tokens'
export type {
  GoodsCatalogDroppedField,
  GoodsCatalogPage,
  GoodsCatalogPageRequest,
  GoodsCatalogSkippedDuplicate,
  GoodsImportInput,
  GoodsImportResponse,
  UpdateGoodsItemInput,
  UpdateGoodsItemsRequest,
  UpdateGoodsItemsResponse,
} from './application'
