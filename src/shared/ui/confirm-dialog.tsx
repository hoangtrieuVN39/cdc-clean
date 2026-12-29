'use client'

import { TriangleAlert } from '@logiup/icons'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@logiup/ui'

import { COLOR } from './design-tokens'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
  /** `destructive` reads as a hard warning: red title, icon and confirm button. */
  variant?: 'default' | 'destructive'
  onConfirm: () => void
  onCancel: () => void
}

/** Shared yes/no confirmation dialog. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  variant = 'default',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const isDestructive = variant === 'destructive'
  const accentColor = isDestructive ? COLOR.red : COLOR.brand
  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onCancel()
        }
      }}
    >
      <AlertDialogContent className="max-w-sm! gap-4 rounded-2xl p-6 shadow-xl sm:max-w-md!">
        <AlertDialogHeader className="gap-2">
          <AlertDialogTitle className="flex items-center gap-2 text-lg font-bold" style={{ color: accentColor }}>
            {isDestructive && <TriangleAlert className="size-5 shrink-0" aria-hidden="true" />}
            {title}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm leading-relaxed" style={{ color: COLOR.grey }}>
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="-mx-6 -mb-6 flex-row-reverse justify-end gap-3 rounded-b-2xl border-t-0 bg-transparent p-6 pt-0">
          <Button
            type="button"
            onClick={onConfirm}
            accentColor={accentColor}
            className="h-10 px-4 text-sm font-bold text-white hover:brightness-110 active:scale-[0.98]"
          >
            {confirmLabel}
          </Button>
          <Button
            type="button"
            onClick={onCancel}
            variant="outline"
            accentColor={accentColor}
            className="h-10 bg-card px-4 text-sm font-bold active:scale-[0.98]"
          >
            {cancelLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
