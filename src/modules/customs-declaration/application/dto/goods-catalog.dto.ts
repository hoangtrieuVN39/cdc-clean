import type {GoodsCatalogItem} from '../../domain';

export interface GoodsCatalogPageRequest {
  q?: string;
  cursor?: string;
  limit?: number;
}

export interface GoodsCatalogPage {
  items: GoodsCatalogItem[];
  /** Pass back as `cursor` to load the next page; `null` on the last page. */
  nextCursor: string | null;
}

export interface GoodsImportRequest {
  catalogItemIds: string[];
  position?: number;
}

export interface GoodsImportResponse {
  requested: number;
  added: number;
  skippedDuplicates: GoodsCatalogSkippedDuplicate[];
  notFound: string[];
  droppedFields: GoodsCatalogDroppedField[];
}

export interface GoodsCatalogSkippedDuplicate {
  catalogItemId: string;
  name: string;
  matchedGoodsItemIds: string[];
}

interface GoodsCatalogDroppedField {
  catalogItemId: string;
  field: string;
  reason: 'UNIT_NOT_MAPPED' | 'EXPORT_DECLARATION';
}
