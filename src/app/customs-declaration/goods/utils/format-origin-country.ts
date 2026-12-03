import { EM_DASH } from '@/shared/ui/design-tokens'

const countryNames = new Intl.DisplayNames(['vi'], { type: 'region' })

/** ISO 3166-1 alpha-2 code → "Việt Nam (VN)"; the bare code when the name is unknown. */
export function formatOriginCountry(code: string | null): string {
  if (!code) return EM_DASH
  const upper = code.toUpperCase()
  try {
    const name = countryNames.of(upper)
    return name && name !== upper ? `${name} (${upper})` : upper
  } catch {
    return upper
  }
}
