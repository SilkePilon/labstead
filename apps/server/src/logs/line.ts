import { stripVTControlCharacters } from 'node:util';
import { isContinued } from '@labstead/protocol/reading';
import type { LogLine } from '@labstead/sdk';
import { type Level, levelOfText, levelOfValue } from './level.ts';
import { timeOfText, timeOfValue } from './time.ts';

const LONGEST = 8000;
const controls = /[^\P{Cc}\t\n]/gu;

export interface Row extends LogLine {
  time: number;
  level: Level;
}
export interface Told {
  fields?: Record<string, unknown>;
}

const fieldsOf = (text: string): Record<string, unknown> | undefined => {
  if (!text.startsWith('{') || !text.endsWith('}')) return undefined;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
};
const pick = (fields: Record<string, unknown>, names: string[]) =>
  names.map((name) => fields[name]).find((value) => value !== undefined && value !== null);
export const cleanText = (text: string) => {
  const short = text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text;
  const plain = short.includes('\u001b') || short.includes('\u009b') ? stripVTControlCharacters(short) : short;
  return plain.replace(controls, '').trimEnd();
};

export const createReader = (zone: string) => {
  let before: { level: Level; time: number } = { level: 'info', time: 0 };
  return (line: LogLine): (Row & Told) | undefined => {
    const text = cleanText(line.text);
    if (!text) return undefined;
    const fields = fieldsOf(text);
    const continued = !fields && isContinued(text);
    const level =
      line.level ??
      (fields
        ? levelOfValue(
            pick(fields, ['level', 'lvl', 'severity', 'loglevel', 'log.level', 'levelname', '@l', 'PRIORITY']),
          )
        : continued
          ? before.level
          : levelOfText(text)) ??
      'info';
    const time =
      line.time ??
      (fields
        ? timeOfValue(pick(fields, ['time', 'ts', 'timestamp', '@timestamp', 't', '@t', 'asctime', 'datetime']), zone)
        : continued
          ? before.time || undefined
          : timeOfText(text, zone)) ??
      Date.now();
    before = { level, time };
    return { time, level, text, ...(line.from && { from: line.from }), ...(fields && { fields }) };
  };
};
