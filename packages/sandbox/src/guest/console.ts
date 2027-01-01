import type { LogLevel } from '../types.ts';
import { emit } from './raw.ts';

const MAX_LINE = 4096;
const { stringify } = JSON;

function show(value: unknown): string {
  try {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return `${value.name}: ${value.message}\n${value.stack ?? ''}`.trimEnd();
    if (typeof value === 'object' && value !== null) return stringify(value) ?? String(value);
    return String(value);
  } catch {
    return '[unreadable]';
  }
}

const write =
  (level: LogLevel) =>
  (...values: unknown[]): void => {
    let line = '';
    for (const value of values) {
      line += `${line ? ' ' : ''}${show(value)}`;
      if (line.length > MAX_LINE) break;
    }
    emit('log', level, line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}…` : line);
  };

export const console = {
  debug: write('debug'),
  log: write('info'),
  info: write('info'),
  warn: write('warn'),
  error: write('error'),
};
