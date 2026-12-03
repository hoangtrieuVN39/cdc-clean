import type { CSSProperties } from 'react'

import { COLOR } from '@/shared/ui/design-tokens'

/** Brand-green header bar shared by the goods grid and the catalogue table. */
export const HEADER_ROW_STYLE: CSSProperties = {
  backgroundColor: COLOR.tableHeader,
  color: COLOR.onTableHeader,
  borderBottom: '1px solid rgba(0,0,0,0.1)',
}
export const HEADER_ROW_HEIGHT_PX = 39
export const HEADER_TEXT_CLASS = 'text-xs leading-none font-semibold text-white'
export const ROW_CLASS = '[&>td]:border-[0.5px]! [&>td]:border-border! [&>td]:bg-card!'
