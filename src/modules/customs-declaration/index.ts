// Public API of the customs-declaration module. Repositories, wiring helpers, and internal DTOs stay internal.

// Entities the UI renders and calls
export {GoodsCatalogItem, GoodsItem} from './domain';

// Policies the UI applies while editing
export {
  isValidGoodsItemEditValue,
  normalizeGoodsItemEditValue,
  type GoodsItemEditField,
} from './domain';

// Errors the UI tells apart
export {
  CustomsDeclarationGoodsLimitExceededError,
  CustomsDeclarationRevisionConflictError,
  CustomsDeclarationValidationError,
} from './domain';

export type {
  CustomsDeclarationService,
  GoodsCatalogService,
  ImportGoodsFromCatalogUseCase,
} from './application';

export {
  createCustomsDeclarationModules,
  type RuntimeMode,
} from './di/wiring';
export {
  CUSTOMS_DECLARATION_SERVICE,
  GOODS_CATALOG_SERVICE,
  IMPORT_GOODS_FROM_CATALOG_USE_CASE,
} from './di/tokens';
export type {
  GoodsImportResponse,
  UpdateGoodsItemInput,
  UpdateGoodsItemsRequest,
} from './application';
