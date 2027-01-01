import { limits, type Settings } from '@labstead/protocol';

const fahrenheit = new Set(['US', 'BS', 'BZ', 'KY', 'FM', 'LR', 'MH', 'PW']);
const currencies: Record<string, string> = {
  US: '$',
  CA: '$',
  AU: '$',
  NZ: '$',
  GB: '£',
  CH: 'CHF',
  SE: 'kr',
  NO: 'kr',
  DK: 'kr',
  IS: 'kr',
  PL: 'zł',
  CZ: 'Kč',
  HU: 'Ft',
  JP: '¥',
  CN: '¥',
  IN: '₹',
  BR: 'R$',
  TR: '₺',
  KR: '₩',
  IL: '₪',
  UA: '₴',
  ZA: 'R',
};
const prices: Record<string, number> = { '€': 0.26, '£': 0.26, $: 0.17 };

export const knownZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};
const localeOf = (language: string | undefined) => {
  try {
    return language ? new Intl.Locale(language).maximize() : null;
  } catch {
    return null;
  }
};
const american = /^(America|US|Etc)\/|^Pacific\/(Honolulu|Guam|Saipan|Pago_Pago|Midway)$/;
const livesElsewhere = (region: string, zone: string) => region === 'US' && zone.includes('/') && !american.test(zone);
const regionIn = (zone: string) => (zone === 'Europe/London' ? 'GB' : zone.startsWith('Europe/') ? '' : 'AU');

export const unitsFor = (visitor: { timeZone?: string; language?: string } = {}): Settings['units'] => {
  const locale = localeOf(visitor.language);
  const zone = visitor.timeZone ?? process.env.TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const spoken = locale?.region ?? '';
  const isElsewhere = livesElsewhere(spoken, zone);
  const region = isElsewhere ? regionIn(zone) : spoken;
  const currency = currencies[region] ?? '€';
  const cycle =
    isElsewhere && zone.startsWith('Europe/')
      ? 'h23'
      : locale
        ? new Intl.DateTimeFormat(locale.toString(), { hour: 'numeric' }).resolvedOptions().hourCycle
        : 'h23';
  return {
    temperature: fahrenheit.has(region) ? 'fahrenheit' : 'celsius',
    clock: cycle === 'h12' || cycle === 'h11' ? 12 : 24,
    currency,
    energyPrice: prices[currency] ?? 0,
    timeZone: knownZone(zone) ? zone : 'UTC',
  };
};
export const firstSettings = (): Settings => ({
  name: 'Home',
  units: unitsFor(),
  look: { accent: '#a8c8ff', ground: 'glow', health: true, size: 100, corners: 'round', motion: true },
  save: 'direct',
  assistant: { on: false, model: null, fast: null, mode: 'ask', investigate: false, budget: null },
  metrics: false,
  icons: true,
  limits: { ...limits },
  alerts: { jobs: true, updates: true, muted: null, channels: ['push'], quiet: null },
});
