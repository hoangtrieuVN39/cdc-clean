'use client'

import { X } from '@logiup/icons'
import { Dialog, DialogContent, DialogTitle, Spinner, toast } from '@logiup/ui'
import type { Dispatch, ReactNode, SetStateAction } from 'react'

import { ConfirmDialog } from '@/shared/ui/confirm-dialog'
import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'
import { useCatalog } from './hooks/use-catalog'

const SECONDARY_BUTTON_CLASS =
  'flex h-8 w-[80px] cursor-pointer items-center justify-center rounded-[6px] bg-background text-[13px] font-semibold hover:bg-[var(--muted-foreground)]/10 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60'
const PRIMARY_BUTTON_CLASS =
  'flex h-8 w-[80px] cursor-pointer items-center justify-center gap-[7px] rounded-[6px] text-[13px] font-semibold text-white hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60'

/** Owns dialog dismissal paths, including overlay and Escape, while the dialog owns confirmation state. */
export function CatalogDialogControls({
  onClose, children, confirmingDiscard, setConfirmingDiscard,
}: {
  onClose: () => void
  children: ReactNode
  confirmingDiscard: boolean
  setConfirmingDiscard: Dispatch<SetStateAction<boolean>>
}) {
  const t = useT()
  const { hasUnsavedChanges, importing, canImport, submit } = useCatalog()
  const requestClose = () => {
    if (hasUnsavedChanges || importing) setConfirmingDiscard(true)
    else onClose()
  }

  const handleImport = async () => {
    const effect = await submit()
    if (effect.toast) toast[effect.toast.tone](effect.toast.message)
    if (effect.close) onClose()
  }

  return (
    <>
      <Dialog
        open
        modal={!confirmingDiscard}
        onOpenChange={(open) => { if (!open && !confirmingDiscard) requestClose() }}
      >
        <DialogContent
          showCloseButton={false}
          className="flex h-[808px] max-h-[85vh] max-w-4xl min-w-0 flex-col gap-0 overflow-hidden rounded-none rounded-t-lg p-0 sm:max-w-[1320px] dark:ring-white/25"
        >
          <div className="flex h-[60px] shrink-0 items-center justify-between border-b px-6" style={{ borderColor: COLOR.tableBorder }}>
            <DialogTitle className="text-[20px] leading-none font-semibold text-foreground">{t('goodsImportTitle')}</DialogTitle>
            <button type="button" onClick={requestClose} aria-label={t('goodsImportCancel')} className="cursor-pointer rounded p-1 hover:bg-muted">
              <X className="size-5" style={{ color: COLOR.grey }} />
            </button>
          </div>

          {children}

          <div className="flex shrink-0 items-center justify-end gap-3 px-6 pt-[22px] pb-[21px]">
            <button type="button" onClick={requestClose} className={SECONDARY_BUTTON_CLASS} style={{ color: COLOR.grey, border: `1px solid ${COLOR.grey}` }}>
              {t('goodsImportCancel')}
            </button>
            <button type="button" onClick={() => void handleImport()} disabled={!canImport} className={PRIMARY_BUTTON_CLASS} style={{ backgroundColor: COLOR.tableHeader }}>
              {importing && <Spinner className="size-4" />}
              {t('goodsImportSave')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {confirmingDiscard && <style>{'[data-slot="dialog-overlay"] { opacity: 0; }'}</style>}
      <ConfirmDialog
        open={confirmingDiscard}
        variant="destructive"
        title={t('goodsImportUnsavedTitle')}
        description={t(importing ? 'goodsImportPendingDeparture' : 'goodsImportUnsavedDescription')}
        confirmLabel={t('goodsImportUnsavedConfirm')}
        cancelLabel={t('goodsImportUnsavedKeep')}
        onConfirm={() => { setConfirmingDiscard(false); onClose() }}
        onCancel={() => setConfirmingDiscard(false)}
      />
    </>
  )
}
