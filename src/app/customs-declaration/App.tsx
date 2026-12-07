'use client'

import type { AppCore } from '@logiup/frontend-core'
import { AppCoreProvider } from '@logiup/frontend-core/react'

import { GoodsSection } from './goods'
import { I18nProvider } from './i18n/i18n'

/**
 * APP (rwca `web/index`): mounts the app core built by `createWebAppCore` and the presentation
 * providers. No logic.
 */
export default function App({ app, shipmentId }: { app: AppCore; shipmentId: string }) {
  return (
    <AppCoreProvider app={app}>
      <I18nProvider>
        {/* A new shipment starts a clean workflow: no old drafts, in-flight save or open import dialog. */}
        <GoodsSection key={shipmentId} shipmentId={shipmentId} />
      </I18nProvider>
    </AppCoreProvider>
  )
}
