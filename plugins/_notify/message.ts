import type { Lab, Message, MessagePart } from '@labstead/sdk';

export type Any = Lab<any, any, any>;
export type Tone = Message['tone'];

export const OPEN = 'Open details';
export const colors: Record<Tone, string> = { bad: '#e5484d', look: '#f5a524', ok: '#30a46c' };
export const marks: Record<Tone, string> = { bad: '🔴', look: '🟠', ok: '🟢' };
export const colorNumber = (tone: Tone) => Number.parseInt(colors[tone].slice(1), 16);

export const isOver = ({ tone, id, parts, urgent }: Message) =>
  tone === 'ok' && !urgent && (id !== undefined || parts !== undefined);

export const partsOf = ({ parts, ...message }: Message): MessagePart[] => (parts?.length ? parts : [message]);

export const cut = (text: string, most: number): string => {
  const letters = [...text];
  return letters.length > most
    ? `${letters
        .slice(0, most - 1)
        .join('')
        .trimEnd()}…`
    : text;
};

const sizeOf = (text: string) => new TextEncoder().encode(text).length;
export const cutBytes = (text: string, most: number): string => {
  if (sizeOf(text) <= most) return text;
  let size = 3;
  let kept = '';
  for (const letter of text) {
    size += sizeOf(letter);
    if (size > most) break;
    kept += letter;
  }
  return `${kept.trimEnd()}…`;
};

export interface Fit {
  most: number;
  count?: number;
  size?: (text: string) => number;
  between?: string;
}
export const fitParts = <T>(
  parts: readonly T[],
  write: (part: T) => string,
  { most, count = parts.length, size = (text) => text.length, between = '\n' }: Fit,
): string => {
  const lines: string[] = [];
  const room = most - 12;
  let used = 0;
  for (const part of parts.slice(0, count)) {
    const line = write(part);
    used += size(line) + size(between);
    if (used > room) break;
    lines.push(line);
  }
  const rest = parts.length - lines.length;
  return [...lines, ...(rest > 0 ? [`${rest} more`] : [])].join(between);
};

export const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
export const escapeAttribute = (text: string) => escapeHtml(text).replaceAll('"', '&quot;');
export const escapeMarkdown = (text: string) => text.replace(/[\\`*_~|[\]()<>#]/g, '\\$&');

export const bodyLine = ({ title, text, tone }: MessagePart) => (tone === 'ok' ? title : `${title}. ${text}`);
