import { Toaster } from '@logiup/ui'
import type { ReactNode } from 'react'

import './globals.css'

export const metadata = { title: 'Nhập danh sách hàng hóa' }

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi">
      <body>
        {children}
        <Toaster richColors closeButton position="top-right" />
      </body>
    </html>
  )
}
