import { asSingleton, type AppModule } from '@logiup/frontend-core'

import { ConsoleAnalytics } from '@/lib/infrastructure/analytics'
import { SystemClock } from '@/lib/infrastructure/clock'
import { CryptoIdGenerator } from '@/lib/infrastructure/id-generator'
import { createPlatformApiClient } from '@/lib/infrastructure/platform-api'
import { createQueryClient } from '@/lib/infrastructure/query-client'

import { ANALYTICS, CLOCK, ID_GENERATOR, PLATFORM_API_CLIENT, QUERY_CLIENT } from './tokens'

export interface InfrastructureOptions {
  platformBaseUrl: string
}

/** Shared DI wiring: technical capabilities every module's repositories share. */
export function createInfrastructureModule({ platformBaseUrl }: InfrastructureOptions): AppModule {
  return {
    name: 'infrastructure',
    providers: [
      asSingleton(QUERY_CLIENT, () => createQueryClient()),
      asSingleton(PLATFORM_API_CLIENT, () => createPlatformApiClient({ basePath: platformBaseUrl })),
      asSingleton(ANALYTICS, () => new ConsoleAnalytics()),
      asSingleton(CLOCK, () => new SystemClock()),
      asSingleton(ID_GENERATOR, () => new CryptoIdGenerator()),
    ],
  }
}
