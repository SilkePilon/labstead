import { type LogLevel, logLevels } from './config.ts';
import type { Log } from './core.ts';

const hidden = /pass(word)?$|secret|token|(^|[a-z_-])key$|cookie|authorization|credential|^code$/i;
const clean = (text: string) =>
  text
    .replace(/(\w+:\/\/)[^\s/@]+@/g, '$1[hidden]@')
    .replace(/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, '$1 [hidden]')
    .replace(/([?&](?:api_?key|token|password|secret|code)=)[^&\s]+/gi, '$1[hidden]');

const show = (value: unknown, name = ''): string => {
  if (hidden.test(name) && value !== undefined && value !== null && typeof value !== 'boolean') return '[hidden]';
  if (value instanceof Error) return show(value.message);
  if (typeof value === 'string') {
    const text = clean(value);
    return /^[^\s"=]+$/.test(text) ? text : JSON.stringify(text);
  }
  if (value && typeof value === 'object') {
    return clean(
      JSON.stringify(value, (key, inner) =>
        key && hidden.test(key) && typeof inner !== 'boolean' ? '[hidden]' : inner,
      ),
    );
  }
  return String(value);
};
const two = (value: number) => String(value).padStart(2, '0');
const clock = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`;

export const createLog = (lowest: LogLevel, write: (line: string) => void = (line) => process.stdout.write(line)) => {
  const from = logLevels.indexOf(lowest);
  return (scope: string): Log => {
    const at = (level: LogLevel) =>
      logLevels.indexOf(level) < from
        ? () => {}
        : (message: string, details: Record<string, unknown> = {}) => {
            const facts = Object.entries(details)
              .filter(([, value]) => value !== undefined)
              .map(([name, value]) => `${name}=${show(value, name)}`);
            write(
              `${[clock(new Date()), level.toUpperCase().padEnd(5), scope.padEnd(9), clean(message), ...facts].join(' ')}\n`,
            );
            if (level === 'error' && details.error instanceof Error && details.error.stack) {
              const stack = details.error.stack.split('\n').slice(1, 7).join('\n');
              if (stack) write(`${clean(stack)}\n`);
            }
          };
    return { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
  };
};
