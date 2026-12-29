export type AnalyticsProperties = Readonly<
  Record<string, string | number | boolean>
>;

/** INFRASTRUCTURE: product analytics sink. Module adapters reduce their events to these properties. */
export interface Analytics {
  capture(event: string, properties: AnalyticsProperties): void;
}

export class ConsoleAnalytics implements Analytics {
  capture(event: string, properties: AnalyticsProperties): void {
    console.info('[analytics]', event, properties);
  }
}
