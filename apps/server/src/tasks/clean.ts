import { stripVTControlCharacters } from 'node:util';
import type { LineLevel } from '@labstead/protocol';
import { redact } from '../assistant/tools/text.ts';
import { levelOfText } from '../logs/level.ts';

const LONGEST = 2000;
const ESC = String.fromCharCode(27);
const BACK = String.fromCharCode(8);
const again = new RegExp(`${ESC}\\[(?:2K|[01]?G)`, 'g');
const unseen = /(?!\t)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const keyBegins = /-----BEGIN [A-Z ]*PRIVATE KEY-----/;
const keyEnds = /-----END [A-Z ]*PRIVATE KEY-----/;

const withoutBackspace = (text: string) => {
  if (!text.includes(BACK)) return text;
  const kept: string[] = [];
  for (const letter of text) {
    if (letter === BACK) kept.pop();
    else kept.push(letter);
  }
  return kept.join('');
};
const lastWritten = (line: string) => line.split('\r').findLast((part) => part.trim() !== '') ?? '';

export const plainLines = (text: string): string[] =>
  text
    .replace(again, '\r')
    .split('\n')
    .map((line) => {
      const shown = withoutBackspace(lastWritten(stripVTControlCharacters(line)));
      return shown.replace(unseen, '').trimEnd();
    })
    .filter(Boolean);

export const createHider = () => {
  let inKey = false;
  return (line: string): string | undefined => {
    if (inKey) {
      if (keyEnds.test(line)) inKey = false;
      return undefined;
    }
    if (keyBegins.test(line)) inKey = !keyEnds.test(line);
    const safe = redact(line);
    return safe.length > LONGEST ? `${safe.slice(0, LONGEST)}…` : safe;
  };
};

const broken =
  /^(?:E:|Err:\d|dpkg: error|\S+: error:|Error\b|Failed\b|Cannot\b|Unable to\b|Could not\b|Job for .+ failed\b)/;
const doubtful = /^(?:W:|dpkg: warning|\S+: warning:|Warning\b)/i;
export const levelOfLine = (text: string): LineLevel | undefined => {
  if (broken.test(text)) return 'error';
  if (doubtful.test(text)) return 'warn';
  const level = levelOfText(text);
  return level === 'warn' || level === 'error' ? level : undefined;
};
