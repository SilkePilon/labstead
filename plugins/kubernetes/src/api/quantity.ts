const units: Record<string, number> = {
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  '': 1,
  k: 1e3,
  M: 1e6,
  G: 1e9,
  T: 1e12,
  P: 1e15,
  E: 1e18,
  Ki: 2 ** 10,
  Mi: 2 ** 20,
  Gi: 2 ** 30,
  Ti: 2 ** 40,
  Pi: 2 ** 50,
  Ei: 2 ** 60,
};

export function amountOf(text: string | number | undefined | null): number | undefined {
  if (typeof text === 'number') return text;
  const [, digits, unit] = /^([+-]?[\d.]+(?:[eE][+-]?\d+)?)([a-zA-Z]*)$/.exec(text ?? '') ?? [];
  const factor = units[unit ?? ''];
  const amount = Number(digits);
  return digits === undefined || factor === undefined || !Number.isFinite(amount) ? undefined : amount * factor;
}

const exact = (value: number, factor: number) => Number.isInteger(value / factor);

export function writeBytes(bytes: number): string {
  const whole = Math.round(bytes);
  for (const unit of ['Ti', 'Gi', 'Mi', 'Ki'] as const)
    if (whole > 0 && exact(whole, units[unit]!)) return `${whole / units[unit]!}${unit}`;
  return whole > 2 ** 20 ? `${Math.round(whole / 2 ** 20)}Mi` : String(whole);
}

export const writeCores = (cores: number): string =>
  Number.isInteger(cores) ? String(cores) : `${Math.round(cores * 1000)}m`;
