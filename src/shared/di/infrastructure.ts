import { asSingleton, type AppModule } from '@logiup/frontend-core'

import { ConsoleAnalytics } from '@/lib/infrastructure/analytics'
import { InMemoryCacheManager } from '@/lib/infrastructure/cache-manager'
import { SystemClock } from '@/lib/infrastructure/clock'
import { CryptoIdGenerator } from '@/lib/infrastructure/id-generator'
import { createPlatformApiClient } from '@/lib/infrastructure/platform-api'

import { ANALYTICS, CACHE_MANAGER, CLOCK, ID_GENERATOR, PLATFORM_API_CLIENT } from './tokens'

export interface InfrastructureOptions {
  platformBaseUrl: string
}

/** Shared DI wiring: technical capabilities every module's repositories share. */
export function createInfrastructureModule({ platformBaseUrl }: InfrastructureOptions): AppModule {
  return {
    name: 'infrastructure',
    providers: [
      asSingleton(CACHE_MANAGER, ({ container }) => new InMemoryCacheManager(container.resolve(CLOCK))),
      asSingleton(PLATFORM_API_CLIENT, () => createPlatformApiClient({ basePath: platformBaseUrl })),
      asSingleton(ANALYTICS, () => new ConsoleAnalytics()),
      asSingleton(CLOCK, () => new SystemClock()),
      asSingleton(ID_GENERATOR, () => new CryptoIdGenerator()),
    ],
  }
}
