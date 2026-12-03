export type AnalyticsProperties = Readonly<Record<string, string | number | boolean>>

/** INFRASTRUCTURE: product analytics sink. Module adapters reduce their events to these properties. */
export interface Analytics {
  capture(event: string, properties: AnalyticsProperties): void
}

export class ConsoleAnalytics implements Analytics {
  capture(event: string, properties: AnalyticsProperties): void {
    console.info('[analytics]', event, properties)
  }
}

/** Keeps every captured event in memory, for tests and local demos. */
export class RecordingAnalytics implements Analytics {
  events: Array<{ event: string; properties: AnalyticsProperties }> = []

  capture(event: string, properties: AnalyticsProperties): void {
    this.events.push({ event, properties })
  }
}
