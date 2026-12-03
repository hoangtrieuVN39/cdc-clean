import { createToken } from '@logiup/frontend-core'

import type {
  CustomsDeclarationQueries,
  CustomsDeclarationRepository,
  CustomsDeclarationService,
  CustomsDeclarationTelemetryPort,
  GoodsCatalogRepository,
  GoodsCatalogService,
  ImportGoodsFromCatalogUseCase,
} from '../application'

type CustomsDeclarationDataRepository = CustomsDeclarationRepository & GoodsCatalogRepository

export const CUSTOMS_DECLARATION_QUERIES = createToken<CustomsDeclarationQueries>('customs-declaration.queries')
export const CUSTOMS_DECLARATION_DATA_ADAPTER = createToken<CustomsDeclarationDataRepository>('customs-declaration.data-adapter')
export const CUSTOMS_DECLARATION_REPOSITORY = createToken<CustomsDeclarationRepository>('customs-declaration.repository')
export const GOODS_CATALOG_REPOSITORY = createToken<GoodsCatalogRepository>('customs-declaration.goods-catalog-repository')

export const CUSTOMS_DECLARATION_TELEMETRY = createToken<CustomsDeclarationTelemetryPort>('customs-declaration.telemetry')

export const CUSTOMS_DECLARATION_SERVICE = createToken<CustomsDeclarationService>('customs-declaration.service')
export const GOODS_CATALOG_SERVICE = createToken<GoodsCatalogService>('customs-declaration.goods-catalog-service')
export const IMPORT_GOODS_FROM_CATALOG_USE_CASE = createToken<ImportGoodsFromCatalogUseCase>(
  'customs-declaration.import-goods-from-catalog',
)
