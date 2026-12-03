'use client'

import type { AppCore } from '@logiup/frontend-core'
import { AppCoreProvider } from '@logiup/frontend-core/react'
import { QueryClientProvider } from '@tanstack/react-query'

import { QUERY_CLIENT } from '@/shared/di/tokens'

import { GoodsSectionContainer } from './goods'
import { I18nProvider } from './i18n/i18n'

/**
 * APP (rwca `web/index`): mounts the app core built by `createWebAppCore`, its server-state cache
 * (the infrastructure `QueryClient`) and the presentation providers. No logic.
 */
export default function App({ app, shipmentId }: { app: AppCore; shipmentId: string }) {
  return (
    <AppCoreProvider app={app}>
      <QueryClientProvider client={app.container.resolve(QUERY_CLIENT)}>
        <I18nProvider>
          <GoodsSectionContainer shipmentId={shipmentId} />
        </I18nProvider>
      </QueryClientProvider>
    </AppCoreProvider>
  )
}
