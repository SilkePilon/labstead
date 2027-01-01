const OPEN = 'PLSECRET';
const CLOSE = 'TERCESLP';
const pattern = new RegExp(`${OPEN}((?:[0-9a-f]{4})+)${CLOSE}`, 'g');

export function markSecret(name: string): string {
  let hex = '';
  for (let index = 0; index < name.length; index++) hex += name.charCodeAt(index).toString(16).padStart(4, '0');
  return `${OPEN}${hex}${CLOSE}`;
}

const readName = (hex: string) =>
  String.fromCharCode(...(hex.match(/.{4}/g) ?? []).map((code) => Number.parseInt(code, 16)));

export const hasSecret = (text: string): boolean => text.includes(OPEN);

export const fillSecrets = (text: string, read: (name: string) => string): string =>
  hasSecret(text) ? text.replace(pattern, (_marker, hex: string) => read(readName(hex))) : text;
