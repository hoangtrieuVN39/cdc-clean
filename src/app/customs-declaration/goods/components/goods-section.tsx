'use client';

import {useService} from '@logiup/frontend-core/react';
import {ListPlus} from '@logiup/icons';
import {toast} from '@logiup/ui';
import {useState} from 'react';

import {CUSTOMS_DECLARATION_SERVICE} from '@/modules/customs-declaration';
import {COLOR} from '@/shared/ui/design-tokens';
import {useT} from '@/app/customs-declaration/i18n/i18n';

import {useGoodsEdit} from '../hooks/use-goods-edit';
import {useGoodsItems} from '../hooks/use-goods-items';
import {toGoodsEditFailureMessage} from '../model/goods-update-result';
import {GoodsCatalogImportDialog} from './goods-catalog-import/goods-catalog-import-dialog';
import {GoodsTable} from './goods-table';

interface GoodsSectionProps {
  shipmentId: string;
}

/** Goods section: owns the rows, their edits and the catalogue import dialog. */
export function GoodsSection({shipmentId}: GoodsSectionProps) {
  const t = useT();
  // Controls whether the catalogue dialog is visible.
  const [isImportDialogOpen, setIsImportDialogOpen] = useState(false);

  const customsDeclarationService = useService(CUSTOMS_DECLARATION_SERVICE);
  const goodsItems = useGoodsItems(customsDeclarationService, shipmentId);

  const goodsEdit = useGoodsEdit(
    customsDeclarationService,
    shipmentId,
    goodsItems,
    {
      onFailure: failure => toast.error(toGoodsEditFailureMessage(failure, t)),
    },
  );

  /** Saves pending edits first, because an import reloads the table and the catalogue depends on the saved rows. */
  const openImportDialog = async () => {
    if (await goodsEdit.save()) {
      setIsImportDialogOpen(true);
    }
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg bg-card p-4 shadow-[0_2px_4px_0_rgba(0,0,0,0.1)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold">{t('goodsSectionTitle')}</h2>
        <button
          type="button"
          onClick={() => void openImportDialog()}
          className="flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-3 text-[13px] font-semibold text-white transition-[filter,transform] hover:brightness-110 active:scale-[0.98]"
          style={{backgroundColor: COLOR.tableHeader}}
        >
          <ListPlus className="size-4" aria-hidden="true" />
          {t('goodsImportButton')}
        </button>
      </div>
      <GoodsTable goodsItems={goodsItems} goodsEdit={goodsEdit} />
      {isImportDialogOpen && (
        <GoodsCatalogImportDialog
          shipmentId={shipmentId}
          onClose={() => setIsImportDialogOpen(false)}
        />
      )}
    </section>
  );
}
