import { createAppCore, type AppCore } from '@logiup/frontend-core'

import { createInfrastructureModule } from '@/shared/di/infrastructure'
import { createCustomsDeclarationModules, type RuntimeMode } from '@/modules/customs-declaration'
export interface WebAppOptions {
  platformBaseUrl: string
  mode: RuntimeMode
  /** Asks for the in-memory customs mock; ignored in production. */
  customsDeclarationMockRequested: boolean
}

/**
 * COMPOSITION ROOT (rwca `di/index`): the only place that knows every module's DI. A new module
 * adds one `di/<module>.ts` and one line here.
 */
export function createWebAppCore(options: WebAppOptions): AppCore {
  return createAppCore({
    name: 'cdc-goods-import',
    modules: [
      createInfrastructureModule({ platformBaseUrl: options.platformBaseUrl }),
      ...createCustomsDeclarationModules({ mockRequested: options.customsDeclarationMockRequested, mode: options.mode }),
    ],
  })
}
