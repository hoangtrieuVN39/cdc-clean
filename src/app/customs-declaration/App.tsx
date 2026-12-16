'use client'

import type { AppCore } from '@logiup/frontend-core'
import { AppCoreProvider } from '@logiup/frontend-core/react'
import { useState } from 'react'

import { GoodsSection } from './goods'
import { I18nProvider } from './i18n/i18n'

/**
 * APP (rwca `web/index`): mounts the app core built by `createWebAppCore` and the presentation
 * providers. No logic.
 */
export default function App({ app, shipmentId }: { app: AppCore; shipmentId: string }) {
  const [activeShipment, setActiveShipment] = useState(shipmentId)
  const [unconfirmedImports] = useState(() => new Set<string>())
  return (
    <AppCoreProvider app={app}>
      <I18nProvider>
        <GoodsSection key={activeShipment} shipmentId={activeShipment}
          requestedShipment={shipmentId} onSwitchShipment={setActiveShipment}
          unconfirmedImports={unconfirmedImports} />
      </I18nProvider>
    </AppCoreProvider>
  )
}
