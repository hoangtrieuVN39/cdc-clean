'use client'

import { useRef } from 'react'

import type { GoodsItem, GoodsItemEditField } from '@/modules/customs-declaration'
import { COLOR } from '@/shared/ui/design-tokens'
import { useT } from '@/app/customs-declaration/i18n/i18n'

import { useGoods } from '../hooks/use-goods'

interface GoodsCellInputProps {
  item: GoodsItem
  field: GoodsItemEditField
  label: string
  /** Shown under the cell while it is invalid; also read out by screen readers. */
  errorText: string
}

/** A table cell that is an input: click and type, no edit-mode switch. Leaving the cell saves what was typed. */
export function GoodsCellInput({ item, field, label, errorText }: GoodsCellInputProps) {
  const { valueOf, isInvalid, setField, finishField, status } = useGoods()
  const t = useT()
  const composing = useRef(false)
  const invalid = isInvalid(item, field)
  const value = valueOf(item, field)
  const stored = item[field] ?? ''
  const comparison = status === 'failed' && value !== stored ? t('goodsEditCurrentValue', { value: stored || '—' }) : undefined
  return (
    <div className="flex w-full flex-col gap-0.5">
      <input
        type="text"
        value={value}
        aria-label={label}
        title={comparison}
        aria-description={comparison}
        aria-invalid={invalid}
        onChange={(event) => setField(item, field, event.target.value)}
        onCompositionStart={() => { composing.current = true }}
        onCompositionEnd={() => { composing.current = false }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || composing.current || event.nativeEvent.isComposing) return
          event.preventDefault()
          finishField(item, field)
          event.currentTarget.blur()
        }}
        onBlur={() => { if (!composing.current) finishField(item, field) }}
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
