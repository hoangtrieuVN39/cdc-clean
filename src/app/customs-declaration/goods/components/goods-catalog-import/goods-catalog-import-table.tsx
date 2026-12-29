'use client';

import {PackageOpen} from '@logiup/icons';
import {
  DataTable,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@logiup/ui';
import {useMemo} from 'react';

import type {GoodsCatalogItem} from '@/modules/customs-declaration';
import type {PaginatedList} from '@/shared/hooks/use-cursor-pagination';
import {COLOR} from '@/shared/ui/design-tokens';
import {LoadErrorBanner} from '@/shared/ui/load-error-banner';
import {
  HEADER_ROW_HEIGHT_PX,
  HEADER_ROW_STYLE,
  HEADER_TEXT_CLASS,
  ROW_CLASS,
} from '@/shared/ui/table-style';
import {useT} from '@/app/customs-declaration/i18n/i18n';
import type {
  GoodsCatalogSelection,
  GoodsCatalogTab,
} from '../../model/goods-catalog-selection';

import {goodsCatalogColumns} from './goods-catalog-columns';

const CATALOG_TABLE_CONFIG = {
  rowKey: (item: GoodsCatalogItem) => item.id,
  getRowLabel: (item: GoodsCatalogItem) => item.name,
  rowClassName: () => ROW_CLASS,
  skeletonRowCount: 10,
  estimatedRowHeight: 58,
  headerRowStyle: HEADER_ROW_STYLE,
  headerRowHeight: HEADER_ROW_HEIGHT_PX,
  headerTextClassName: HEADER_TEXT_CLASS,
} as const;

interface GoodsCatalogImportTableProps {
  list: PaginatedList<GoodsCatalogItem>;
  selection: GoodsCatalogSelection;
  activeTab: GoodsCatalogTab;
}

/** Selectable catalogue table with initial-load and load-more error banners. */
export function GoodsCatalogImportTable({
  list,
  selection,
  activeTab,
}: GoodsCatalogImportTableProps) {
  const t = useT();

  // Rebuild columns when the tab, visible rows or selection changes.
  const columns = useMemo(
    () =>
      goodsCatalogColumns({t, activeTab, visibleItems: list.items, selection}),
    [t, activeTab, list.items, selection],
  );

  const isSelectedTab = activeTab === 'SELECTED';

  // A page can be empty because the declaration already has all of it, so say "nothing" only after the last page.
  const emptyState = list.hasMore ? null : (
    <Empty className="py-6">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <PackageOpen />
        </EmptyMedia>
        <EmptyTitle>
          {t(isSelectedTab ? 'goodsImportSelectedEmpty' : 'goodsImportEmpty')}
        </EmptyTitle>
        {!isSelectedTab && (
          <EmptyDescription>
            {t('goodsImportEmptyDescription')}
          </EmptyDescription>
        )}
      </EmptyHeader>
    </Empty>
  );

  if (list.error != null) {
    return (
      <LoadErrorBanner
        message={t('goodsImportLoadFailed')}
        retryLabel={t('retry')}
        onRetry={list.reload}
        className="mx-2 rounded-lg border"
      />
    );
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden border-[0.5px] bg-card"
      style={{borderColor: COLOR.tableBorder}}
    >
      <div className="min-h-0 flex-1">
        <DataTable
          key={activeTab}
          {...CATALOG_TABLE_CONFIG}
          columns={columns}
          data={list.items}
          loading={list.loading}
          isLoadingMore={list.loadingMore}
          // DataTable refires onEndReached while hasMore is true, so a failed page must wait for the retry button.
          hasMore={list.hasMore && list.loadMoreError == null}
          onEndReached={list.loadMore}
          emptyState={emptyState}
        />
      </div>
      {list.loadMoreError != null && (
        <LoadErrorBanner
          message={t('goodsImportLoadFailed')}
          retryLabel={t('retry')}
          onRetry={list.loadMore}
          disabled={list.loadingMore}
          className="border-t"
        />
      )}
    </div>
  );
}
