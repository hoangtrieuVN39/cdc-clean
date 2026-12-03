import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { createElement, type ReactNode } from 'react'

/** Test wrapper: the React Query provider bound to the app's own QueryClient, the way `App` mounts it. */
export function appQueryWrapper(client: QueryClient) {
  return function AppQueryWrapper({ children }: { children: ReactNode }) {
    return createElement(QueryClientProvider, { client }, children)
  }
}
