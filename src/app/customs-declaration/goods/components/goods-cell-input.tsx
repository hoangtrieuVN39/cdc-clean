'use client'

import { COLOR } from '@/shared/ui/design-tokens'

interface GoodsCellInputProps {
  value: string
  label: string
  invalid: boolean
  /** Shown under the cell while it is invalid; also read out by screen readers. */
  errorText: string
  onChange: (value: string) => void
  /** Leaving the cell is a natural moment to save what was typed. */
  onBlur: () => void
}

/** A table cell that is an input: click and type, no edit-mode switch. */
export function GoodsCellInput({ value, label, invalid, errorText, onChange, onBlur }: GoodsCellInputProps) {
  return (
    <div className="flex w-full flex-col gap-0.5">
      <input
        type="text"
        value={value}
        aria-label={label}
        aria-invalid={invalid}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className="h-8 w-full rounded-[4px] border border-transparent bg-transparent px-2 text-xs outline-none"
        style={invalid ? { borderColor: COLOR.orange } : undefined}
      />
      {invalid && (
        <span role="alert" className="px-2 text-[11px]" style={{ color: COLOR.orange }}>
          {errorText}
        </span>
      )}
    </div>
  )
}
