'use client';

import {useService} from '@logiup/frontend-core/react';
import {X} from '@logiup/icons';
import {Dialog, DialogContent, DialogTitle, Spinner, toast} from '@logiup/ui';
import {useState} from 'react';

import {
  GOODS_CATALOG_SERVICE,
  IMPORT_GOODS_FROM_CATALOG_USE_CASE,
} from '@/modules/customs-declaration';
import {ConfirmDialog} from '@/shared/ui/confirm-dialog';
import {COLOR} from '@/shared/ui/design-tokens';
import {useT} from '@/app/customs-declaration/i18n/i18n';
import {useGoodsCatalog} from '../../hooks/use-goods-catalog';
import {useGoodsImport} from '../../hooks/use-goods-import';
import {
  toImportFailure,
  toImportSuccess,
  type GoodsImportResult,
} from '../../model/goods-import-result';

import {GoodsCatalogImportTable} from './goods-catalog-import-table';
import {GoodsCatalogImportToolbar} from './goods-catalog-import-toolbar';

const SECONDARY_BUTTON_CLASS =
  'flex h-8 w-[80px] cursor-pointer items-center justify-center rounded-[6px] bg-background text-[13px] font-semibold hover:bg-[var(--muted-foreground)]/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60';

const PRIMARY_BUTTON_CLASS =
  'flex h-8 w-[80px] cursor-pointer items-center justify-center gap-[7px] rounded-[6px] text-[13px] font-semibold text-white hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60';

interface GoodsCatalogImportDialogProps {
  shipmentId: string;
  onClose: () => void;
}

/** Catalogue import dialog with search, tabs and selectable catalogue rows. */
export function GoodsCatalogImportDialog({
  shipmentId,
  onClose,
}: GoodsCatalogImportDialogProps) {
  const t = useT();

  const {list, filter, selection} = useGoodsCatalog(
    useService(GOODS_CATALOG_SERVICE),
    shipmentId,
  );

  const goodsImport = useGoodsImport(
    useService(IMPORT_GOODS_FROM_CATALOG_USE_CASE),
    shipmentId,
  );

  const hasSelection = selection.selectedItems.size > 0;

  // Ask for confirmation when the user closes with an unsubmitted selection.
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);

  /** Closes immediately when clean, asks first when a selection is pending, and waits for a running import. */
  const requestClose = () => {
    if (goodsImport.importing) {
      return;
    }

    if (hasSelection) {
      setConfirmingDiscard(true);
    } else {
      onClose();
    }
  };

  /** Submits selected items, shows the result and closes on success. */
  const handleImport = async () => {
    let result: GoodsImportResult | null;

    try {
      const response = await goodsImport.submit([
        ...selection.selectedItems.keys(),
      ]);

      result = toImportSuccess(response, t);
    } catch (error) {
      result = toImportFailure(error, t);
    }

    // Cancelled: the dialog is already gone, so there is nothing to report.
    if (!result) {
      return;
    }

    toast[result.tone](result.message);
    if (result.tone === 'success') {
      onClose();
    }
  };

  return (
    <>
      <Dialog
        open
        // Non-modal while the confirm prompt owns focus, so the two dialogs don't fight over it.
        modal={!confirmingDiscard}
        onOpenChange={open => {
          if (!open && !confirmingDiscard) {
            requestClose();
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[808px] max-h-[85vh] max-w-4xl min-w-0 flex-col gap-0 overflow-hidden rounded-none rounded-t-lg p-0 sm:max-w-[1320px] dark:ring-white/25"
        >
          <div
            className="flex h-[60px] shrink-0 items-center justify-between border-b px-6"
            style={{borderColor: COLOR.tableBorder}}
          >
            <DialogTitle className="text-[20px] leading-none font-semibold text-foreground">
              {t('goodsImportTitle')}
            </DialogTitle>
            <button
              type="button"
              onClick={requestClose}
              disabled={goodsImport.importing}
              aria-label={t('goodsImportCancel')}
              className="cursor-pointer rounded p-1 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60"
            >
              <X className="size-5" style={{color: COLOR.grey}} />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col bg-card px-3 pt-4">
            <div className="flex min-h-0 flex-1 flex-col gap-3 bg-muted">
              <GoodsCatalogImportToolbar
                filter={filter}
                loading={list.loading}
                onReload={list.reload}
              />
              <GoodsCatalogImportTable
                list={list}
                selection={selection}
                activeTab={filter.activeTab}
              />
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-3 px-6 pt-[22px] pb-[21px]">
            <button
              type="button"
              onClick={requestClose}
              disabled={goodsImport.importing}
              className={SECONDARY_BUTTON_CLASS}
              style={{color: COLOR.grey, border: `1px solid ${COLOR.grey}`}}
            >
              {t('goodsImportCancel')}
            </button>
            <button
              type="button"
              onClick={() => void handleImport()}
              disabled={goodsImport.importing || !hasSelection}
              className={PRIMARY_BUTTON_CLASS}
              style={{backgroundColor: COLOR.tableHeader}}
            >
              {goodsImport.importing && <Spinner className="size-4" />}
              {t('goodsImportSave')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {confirmingDiscard && (
        // Both dialogs portal their own blurred overlay; stacked, the blur compounds. Keep only one.
        <style>{'[data-slot="dialog-overlay"] { opacity: 0; }'}</style>
      )}

      <ConfirmDialog
        open={confirmingDiscard}
        variant="destructive"
        title={t('goodsImportUnsavedTitle')}
        description={t('goodsImportUnsavedDescription')}
        confirmLabel={t('goodsImportUnsavedConfirm')}
        cancelLabel={t('goodsImportUnsavedKeep')}
        onConfirm={() => {
          setConfirmingDiscard(false);
          onClose();
        }}
        onCancel={() => setConfirmingDiscard(false)}
      />
    </>
  );
}
