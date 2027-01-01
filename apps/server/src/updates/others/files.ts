import type { UpdatePolicy, UpdateRules } from '@labstead/protocol';
import { isMap, isSeq, parse, parseDocument } from 'yaml';

export interface Imported {
  rules: Partial<UpdateRules>;
  policies: { match: RegExp; policy: UpdatePolicy }[];
  count: number;
}

const withoutComments = (text: string) =>
  text.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (_, quoted?: string) => quoted ?? '',
  );
export const readLoose = (text: string): Record<string, unknown> | undefined => {
  try {
    const found: unknown = parse(withoutComments(text).replace(/\t/g, '  '));
    return found && typeof found === 'object' && !Array.isArray(found) ? (found as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

const topLevel = (text: string, key: string) => {
  const masked = text.replace(
    /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')(\s*:)?|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (whole, quoted?: string, colon?: string) => (quoted && colon ? whole : ' '.repeat(whole.length)),
  );
  let depth = 0;
  const name = new RegExp(`^["']?${key}["']?\\s*:\\s*`);
  for (let i = 0; i < masked.length; i++) {
    const sign = masked[i]!;
    if (sign === '{' || sign === '[') depth++;
    else if (sign === '}' || sign === ']') depth--;
    else if (depth === 1 && /[\w"']/.test(sign) && !/[\w"']/.test(masked[i - 1] ?? '')) {
      const found = name.exec(masked.slice(i));
      if (found) return { from: i + found[0].length };
    }
  }
  return undefined;
};

export const renovate = {
  isOn: (text: string) => readLoose(text)?.enabled !== false,
  off(text: string) {
    const found = topLevel(text, 'enabled');
    if (found) return text.slice(0, found.from) + text.slice(found.from).replace(/^\w+/, 'false');
    const quote = /^\s*(\/\/.*\n\s*)*\{\s*(\/\/.*\n\s*)*"/.test(text) ? '"' : '';
    return text.replace('{', `{\n  ${quote}enabled${quote}: false,`);
  },
  on(text: string) {
    const added = text.replace(/\{\n {2}"?enabled"?: false,/, '{');
    if (added !== text) return added;
    const found = topLevel(text, 'enabled');
    return found ? text.slice(0, found.from) + text.slice(found.from).replace(/^\w+/, 'true') : text;
  },
};

const ours = new Set(['docker', 'docker-compose', 'helm']);
export const dependabot = {
  isOn(text: string) {
    const list = (parse(text) as { updates?: { 'package-ecosystem'?: string }[] } | null)?.updates ?? [];
    return list.some((one) => ours.has(one['package-ecosystem'] ?? ''));
  },
  off(text: string): string | null {
    const document = parseDocument(text);
    const list = document.get('updates');
    if (!isSeq(list)) return null;
    list.items = list.items.filter((one) => !isMap(one) || !ours.has(String(one.get('package-ecosystem'))));
    return list.items.length ? document.toString({ lineWidth: 0 }) : null;
  },
};

const days = (text: unknown): number => {
  const found = /(\d+)\s*(day|week|hour|month)?/i.exec(String(text ?? ''));
  if (!found) return 0;
  const factor = { hour: 1 / 24, day: 1, week: 7, month: 30 }[found[2]?.toLowerCase() ?? 'day'] ?? 1;
  return Number(found[1]) * factor;
};
const ageOf = (count: number): UpdateRules['age'] => (count <= 0 ? 0 : count <= 1 ? 1 : count <= 3 ? 3 : 7);
const clock = (text: string) => {
  const found = /^(\d{1,2})(?::(\d\d))?\s*(am|pm)?$/i.exec(text.trim());
  if (!found) return undefined;
  const hour = (Number(found[1]) % (found[3] ? 12 : 24)) + (found[3]?.toLowerCase() === 'pm' ? 12 : 0);
  return `${String(hour).padStart(2, '0')}:${found[2] ?? '00'}`;
};
const windowOf = (schedule: unknown): UpdateRules['window'] | undefined => {
  const text = [schedule].flat().join(' ');
  const [from, to] = [/after\s+(\d{1,2}(?::\d\d)?\s*(?:am|pm)?)/i, /before\s+(\d{1,2}(?::\d\d)?\s*(?:am|pm)?)/i].map(
    (test) => clock(test.exec(text)?.[1] ?? ''),
  );
  if (from && to) return { from, to };
  return from || to ? { from: from ?? '00:00', to: to ?? '23:59' } : undefined;
};
const matchOf = (pattern: string) => {
  const regex = /^\/(.+)\/i?$/.exec(pattern)?.[1];
  try {
    if (regex) return new RegExp(regex, 'i');
  } catch {
    return /^$/;
  }
  return new RegExp(`(^|/)${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*')}$`, 'i');
};

interface PackageRule {
  matchUpdateTypes?: string[];
  matchPackageNames?: string[];
  matchPackagePatterns?: string[];
  matchDepNames?: string[];
  automerge?: boolean;
  enabled?: boolean;
  minimumReleaseAge?: string;
  ignoreUnstable?: boolean;
}

export const importRenovate = (text: string): Imported => {
  const config = readLoose(text) ?? {};
  const list = (config.packageRules as PackageRule[] | undefined) ?? [];
  const rules: Partial<UpdateRules> = {
    small: config.automerge === true ? 'auto' : 'manual',
    major: config.automerge === true ? 'auto' : 'manual',
  };
  const policies: Imported['policies'] = [];
  if (config.minimumReleaseAge ?? config.stabilityDays)
    rules.age = ageOf(days(config.minimumReleaseAge ?? config.stabilityDays));
  const window = windowOf(config.automergeSchedule ?? config.schedule);
  if (window) rules.window = window;
  const limit = Number(config.prConcurrentLimit ?? config.branchConcurrentLimit ?? 0);
  if (limit) rules.parallel = limit === 1 ? 1 : 3;
  for (const rule of list) {
    const names = [
      ...(rule.matchPackageNames ?? []),
      ...(rule.matchDepNames ?? []),
      ...(rule.matchPackagePatterns ?? []).map((one) => `/${one}/`),
    ].filter((name) => !name.startsWith('!'));
    const types = rule.matchUpdateTypes ?? [];
    if (names.length) {
      const onlyMajor = types.length > 0 && types.every((type) => type === 'major');
      const policy: UpdatePolicy | undefined =
        rule.enabled === false
          ? onlyMajor
            ? { pin: true }
            : { how: 'off' }
          : rule.automerge !== undefined && !onlyMajor
            ? { how: rule.automerge ? 'auto' : 'manual' }
            : undefined;
      if (policy) policies.push(...names.map((name) => ({ match: matchOf(name), policy })));
    } else if (rule.automerge !== undefined) {
      if (!types.length || types.some((type) => type === 'patch' || type === 'minor'))
        rules.small = rule.automerge ? 'auto' : 'manual';
      if (!types.length || types.includes('major')) rules.major = rule.automerge ? 'auto' : 'manual';
    }
  }
  const ignored = (config.ignoreDeps as string[] | undefined) ?? [];
  policies.push(...ignored.map((name) => ({ match: matchOf(name), policy: { how: 'off' as const } })));
  return { rules, policies, count: list.length + ignored.length + Object.keys(rules).length - 2 };
};

interface DependabotEntry {
  'package-ecosystem'?: string;
  cooldown?: { 'default-days'?: number };
  schedule?: { time?: string };
  'open-pull-requests-limit'?: number;
  ignore?: { 'dependency-name'?: string; 'update-types'?: string[] }[];
}
export const importDependabot = (text: string): Imported => {
  const entries = ((parse(text) as { updates?: DependabotEntry[] } | null)?.updates ?? []).filter((one) =>
    ours.has(one['package-ecosystem'] ?? ''),
  );
  const rules: Partial<UpdateRules> = { small: 'manual', major: 'manual' };
  const [first] = entries;
  if (first?.cooldown?.['default-days']) rules.age = ageOf(first.cooldown['default-days']);
  if (first?.['open-pull-requests-limit'] === 1) rules.parallel = 1;
  const ignored = entries.flatMap((one) => one.ignore ?? []).filter((one) => one['dependency-name']);
  const policies = ignored.map((one): Imported['policies'][number] => {
    const types = one['update-types'];
    return {
      match: matchOf(one['dependency-name']!),
      policy: types?.every((type) => type.endsWith('major')) ? { pin: true } : { how: 'off' },
    };
  });
  return { rules, policies, count: policies.length + Object.keys(rules).length - 2 };
};

export const importWatchtower = (values: Record<string, string>): Imported => {
  const rules: Partial<UpdateRules> = { small: 'auto', major: 'manual' };
  const daily = /^(?:\S+\s+)?(\d{1,2})\s+(\d{1,2})\s+\*\s+\*\s+\S+$/.exec(values.WATCHTOWER_SCHEDULE?.trim() ?? '');
  if (daily) {
    const hour = Number(daily[2]);
    const two = (value: number) => String(value % 24).padStart(2, '0');
    rules.window = {
      from: `${two(hour)}:${daily[1]!.padStart(2, '0')}`,
      to: `${two(hour + 2)}:${daily[1]!.padStart(2, '0')}`,
    };
  }
  if (/^true$/i.test(values.WATCHTOWER_ROLLING_RESTART ?? '')) rules.parallel = 1;
  const policies = (values.WATCHTOWER_DISABLE_CONTAINERS ?? '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((name) => ({ match: matchOf(name), policy: { how: 'off' as const } }));
  return { rules, policies, count: policies.length + Object.keys(rules).length - 2 };
};
export const scheduleText = (values: Record<string, string>) => {
  const { window } = importWatchtower(values).rules;
  if (window) return `Every day at ${window.from}`;
  const seconds = Number(values.WATCHTOWER_POLL_INTERVAL ?? 86_400);
  const hours = Math.round(seconds / 3600);
  return hours >= 24 ? 'Every day' : hours > 1 ? `Every ${hours} hours` : 'Every hour';
};
