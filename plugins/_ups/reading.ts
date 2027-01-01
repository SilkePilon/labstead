export interface Reading {
  id: string;
  name: string;
  model?: string;
  online: boolean;
  onBattery: boolean;
  charge?: number;
  load?: number;
  power?: number;
  runtime?: number;
  input?: number;
  serial?: string;
  place?: string;
  low: boolean;
  worn: boolean;
  overloaded: boolean;
  testFailed: boolean;
  testCommand?: string;
  muteCommand?: string;
}
export interface Outage {
  ups: string;
  at: number;
  endedAt?: number;
}

export const numberOf = (text: string | undefined): number | undefined => {
  const value = Number.parseFloat(text ?? '');
  return Number.isFinite(value) ? value : undefined;
};

export const shareOf = (value: number | undefined) =>
  value === undefined ? undefined : Math.min(100, Math.max(0, value));

export const powerOf = (load: number | undefined, nominal: number | undefined) =>
  load === undefined || !nominal ? undefined : (load * nominal) / 100;
