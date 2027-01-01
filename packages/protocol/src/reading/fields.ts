import type { Pair } from './pairs.ts';

const LONGEST = 2000;
const DEEP = 3;
const wrappers = /^(?:attr|attributes|fields|data|extra|meta|jsonPayload|Properties)\./;

const write = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((one) => typeof one !== 'object' || one === null)) return value.join(', ');
  return JSON.stringify(value) ?? '';
};
export function pairsOf(fields: Record<string, unknown>, before = '', depth = 1): Pair[] {
  return Object.entries(fields).flatMap(([name, value]): Pair[] => {
    const full = `${before}${name}`;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const inner = Object.keys(value);
      if (inner.length === 0) return [];
      if (inner.length === 1 && inner[0]!.startsWith('$')) return [[full, write(Object.values(value)[0])]];
      if (depth < DEEP) return pairsOf(value as Record<string, unknown>, `${full}.`, depth + 1);
    }
    return [[full.replace(wrappers, ''), write(value).slice(0, LONGEST)]];
  });
}

export function parseFields(text: string): Record<string, unknown> | undefined {
  if (!text.startsWith('{') || !text.endsWith('}')) return undefined;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

const names = (text: string) => new Set(text.toLowerCase().split(' '));
const roles = {
  time: names('time ts t timestamp @timestamp @t asctime datetime date eventtime start_time _time'),
  level: names('level lvl severity loglevel log.level levelname @l s priority level_value levelno severity_text'),
  message: names('msg message @m @mt text textpayload log short_message full_message body event_message'),
  error: names('err error exception @x errormessage error.message err.message exception.message error_message reason'),
  stack: names(
    'stack stacktrace stack_trace error.stack err.stack error.stack_trace exc_info exc_text traceback exception.stacktrace',
  ),
  source: names(
    'logger logger_name log.logger component module c context sourcecontext @module target subsystem category scope controller name',
  ),
};
export type Role = keyof typeof roles;
export const isRole = (role: Role, name: string) => roles[role].has(name.toLowerCase());

export function take(pairs: Pair[], role: Role, fits: (value: string) => boolean = Boolean): string | undefined {
  const order = [...roles[role]];
  const own = pairs
    .filter(([name, value]) => isRole(role, name) && fits(value))
    .sort(([a], [b]) => order.indexOf(a.toLowerCase()) - order.indexOf(b.toLowerCase()))[0];
  if (!own) return undefined;
  pairs.splice(pairs.indexOf(own), 1);
  return own[1];
}
