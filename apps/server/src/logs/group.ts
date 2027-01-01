import { createHash } from 'node:crypto';
import { maskOf, readLine } from '@labstead/protocol/reading';
import { levelOfText } from './level.ts';
import type { Row } from './line.ts';

const LONGEST_NAME = 140;
const LONGEST_SAMPLE = 600;

const secrets: [RegExp, string][] = [
  [/(\w+:\/\/)[^\s/@]+@/g, '$1…@'],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, '$1 …'],
  [/((?:api[_-]?key|token|passw(?:or)?d|secret|authorization)["']?\s*[=:]\s*["']?)[^\s"',;&]+/gi, '$1…'],
];
const swap = (text: string, list: [RegExp, string][]) => list.reduce((now, [from, to]) => now.replace(from, to), text);
export const titleOf = ({ text }: Pick<Row, 'text'>) => {
  const { message, error, call } = readLine(text);
  const asked = call && `${call.verb} ${call.path} ${call.code ?? ''}`;
  const whole = [asked, message, error].filter(Boolean).join(': ') || text;
  const clean = swap(whole.split('\n')[0]!, secrets).replace(/\s+/g, ' ').trim();
  return clean.length > LONGEST_NAME ? `${clean.slice(0, LONGEST_NAME - 1).trimEnd()}…` : clean;
};
export const markOf = (app: string, title: string) =>
  createHash('sha1')
    .update(`${app}\n${maskOf(title)}`)
    .digest('base64url')
    .slice(0, 14);
export const sampleOf = (text: string) => swap(text.slice(0, LONGEST_SAMPLE), secrets);

const harmless = /\b(?:0|no|zero|without) errors?\b|\berrors?[=:]\s*(?:0|null|none|nil|false|""|\[\])(?:\s|,|$)/i;
export const isTrouble = ({ level, text }: Row) =>
  level === 'error' && !(harmless.test(text) && levelOfText(text) !== 'error');
