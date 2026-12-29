import {createToken} from '@logiup/frontend-core';

import type {
  CustomsDeclarationRepository,
  CustomsDeclarationService,
  CustomsDeclarationTelemetryPort,
  GoodsCatalogRepository,
  GoodsCatalogService,
  ImportGoodsFromCatalogUseCase,
} from '../application';
import type {CustomsDeclarationCache} from '../infrastructure/cache/customs-declaration.cache';

type CustomsDeclarationDataRepository = CustomsDeclarationRepository &
  GoodsCatalogRepository;

export const CUSTOMS_DECLARATION_CACHE = createToken<CustomsDeclarationCache>(
  'customs-declaration.cache',
);
export const CUSTOMS_DECLARATION_DATA_ADAPTER =
  createToken<CustomsDeclarationDataRepository>(
    'customs-declaration.data-adapter',
  );
export const CUSTOMS_DECLARATION_REPOSITORY =
  createToken<CustomsDeclarationRepository>('customs-declaration.repository');
export const GOODS_CATALOG_REPOSITORY = createToken<GoodsCatalogRepository>(
  'customs-declaration.goods-catalog-repository',
);
export const CUSTOMS_DECLARATION_TELEMETRY =
  createToken<CustomsDeclarationTelemetryPort>('customs-declaration.telemetry');
export const CUSTOMS_DECLARATION_SERVICE =
  createToken<CustomsDeclarationService>('customs-declaration.service');
export const GOODS_CATALOG_SERVICE = createToken<GoodsCatalogService>(
  'customs-declaration.goods-catalog-service',
);
export const IMPORT_GOODS_FROM_CATALOG_USE_CASE =
  createToken<ImportGoodsFromCatalogUseCase>(
    'customs-declaration.import-goods-from-catalog',
  );
