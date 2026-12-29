import {EM_DASH} from '@/shared/ui/design-tokens';

const countryNames = new Intl.DisplayNames(['vi'], {type: 'region'});

/** ISO 3166-1 alpha-2 code → "Việt Nam (VN)"; the bare code when the name is unknown. */
export function formatCountry(code: string | null): string {
  if (!code) {
    return EM_DASH;
  }

  const normalizedCode = code.toUpperCase();

  try {
    const name = countryNames.of(normalizedCode);

    return name && name !== normalizedCode
      ? `${name} (${normalizedCode})`
      : normalizedCode;
  } catch {
    return normalizedCode;
  }
}
