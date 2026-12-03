'use client'

import { useState } from 'react'

import App from '@/app/customs-declaration/App'
import { createWebAppCore } from '@/app/di'

const SHIPMENT_ID = process.env.NEXT_PUBLIC_SHIPMENT_ID ?? 'demo-shipment'

function createAppCore() {
  return createWebAppCore({
    platformBaseUrl: process.env.NEXT_PUBLIC_PLATFORM_BASE_URL ?? 'http://localhost:4000',
    mode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    // Dev talks to the in-memory mock unless asked not to; production always uses Platform.
    customsDeclarationMockRequested: process.env.NEXT_PUBLIC_CUSTOMS_MOCK !== '0',
  })
}

export default function Page() {
  const [app] = useState(createAppCore)
  return (
    <main className="mx-auto max-w-[1400px] p-6">
      <App app={app} shipmentId={SHIPMENT_ID} />
    </main>
  )
}
