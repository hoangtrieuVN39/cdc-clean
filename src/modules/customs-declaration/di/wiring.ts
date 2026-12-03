import { asSingleton, type AppModule, type Provider } from '@logiup/frontend-core'

import { CustomsDeclarationService, GoodsCatalogService, ImportGoodsFromCatalogUseCase } from '../application'
import {
  CustomsDeclarationTelemetry,
  HttpCustomsDeclarationRepository,
  MockCustomsDeclarationRepository,
} from '../infrastructure'
import {
  ANALYTICS,
  CACHE_MANAGER,
  CLOCK,
  ID_GENERATOR,
  PLATFORM_API_CLIENT,
} from '@/shared/di/tokens'
import {
  CUSTOMS_DECLARATION_DATA_ADAPTER,
  CUSTOMS_DECLARATION_REPOSITORY,
  CUSTOMS_DECLARATION_SERVICE,
  CUSTOMS_DECLARATION_TELEMETRY,
  GOODS_CATALOG_REPOSITORY,
  GOODS_CATALOG_SERVICE,
  IMPORT_GOODS_FROM_CATALOG_USE_CASE,
} from './tokens'
export type RuntimeMode = 'development' | 'test' | 'production'

export interface CustomsDeclarationDiOptions {
  mockRequested: boolean
  mode: RuntimeMode
}

export const shouldUseCustomsDeclarationMock = ({ mockRequested, mode }: CustomsDeclarationDiOptions) =>
  mockRequested && mode !== 'production'

export function customsDeclarationProviders(options: CustomsDeclarationDiOptions): Provider[] {
  const useMock = shouldUseCustomsDeclarationMock(options)
  return [
    asSingleton(CUSTOMS_DECLARATION_DATA_ADAPTER, ({ container }) =>
      useMock
        ? new MockCustomsDeclarationRepository(container.resolve(CACHE_MANAGER))
        : new HttpCustomsDeclarationRepository(
            container.resolve(PLATFORM_API_CLIENT),
            container.resolve(CACHE_MANAGER),
          ),
    ),
    asSingleton(CUSTOMS_DECLARATION_REPOSITORY, ({ container }) => container.resolve(CUSTOMS_DECLARATION_DATA_ADAPTER)),
    asSingleton(GOODS_CATALOG_REPOSITORY, ({ container }) => container.resolve(CUSTOMS_DECLARATION_DATA_ADAPTER)),
    asSingleton(
      CUSTOMS_DECLARATION_TELEMETRY,
      ({ container }) =>
        new CustomsDeclarationTelemetry(container.resolve(ANALYTICS), container.resolve(CLOCK), container.resolve(ID_GENERATOR)),
    ),
    asSingleton(
      CUSTOMS_DECLARATION_SERVICE,
      ({ container }) => new CustomsDeclarationService(container.resolve(CUSTOMS_DECLARATION_REPOSITORY)),
    ),
    asSingleton(
      GOODS_CATALOG_SERVICE,
      ({ container }) => new GoodsCatalogService(container.resolve(GOODS_CATALOG_REPOSITORY)),
    ),
    asSingleton(
      IMPORT_GOODS_FROM_CATALOG_USE_CASE,
      ({ container }) =>
        new ImportGoodsFromCatalogUseCase(
          container.resolve(GOODS_CATALOG_REPOSITORY),
          container.resolve(CUSTOMS_DECLARATION_TELEMETRY),
        ),
    ),
  ]
}

export function createCustomsDeclarationModules(options: CustomsDeclarationDiOptions): AppModule[] {
  return [{ name: 'customs-declaration', providers: customsDeclarationProviders(options) }]
}
