import type { Lab } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export type Row = Record<string, any>;

export const DAY = 86_400_000;

export const timeOf = (text: string | null | undefined) => {
  const time = text ? Date.parse(text) : Number.NaN;
  return time > 1e12 ? time : undefined;
};

export const spanOf = (text: string | null | undefined) => {
  const [, days = '0', hours, minutes, seconds] = /^(?:(\d+)\.)?(\d+):(\d+):(\d+)/.exec(text ?? '') ?? [];
  if (hours === undefined) return undefined;
  return (((Number(days) * 24 + Number(hours)) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000;
};

export const pageAt = (lab: Any, path: string) => {
  const address = String(lab.config.address);
  return `${/^https?:\/\//.test(address) ? '' : 'http://'}${address.replace(/\/+$/, '')}${path}`;
};

export const plainName = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[[({](19|20)\d\d[\])}].*$/, '')
    .replace(/^(the|a|an) /, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

export const many = (count: number, one: string, more = `${one}s`) => `${count} ${count === 1 ? one : more}`;

export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const qualityOf = (quality: Row | undefined) => {
  const resolution = Number(quality?.quality?.resolution);
  return resolution > 0 ? `${resolution}p` : (quality?.quality?.name as string | undefined);
};
