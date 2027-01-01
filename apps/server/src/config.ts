import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { BlockList, isIP } from 'node:net';
import { join, resolve } from 'node:path';
import { messageOf, StartFault } from './problem.ts';
import { product } from './product.ts';

export const logLevels = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof logLevels)[number];

export interface Config {
  host: string;
  port: number;
  data: string;
  logLevel: LogLevel;
  url: string | null;
  proxies: BlockList;
  secret: string | null;
  demo: DemoHome | null;
  kubeconfig: string | null;
  readOnly: boolean;
  offline: boolean;
  logos: boolean;
  site: string;
  version: string;
  build: string;
}

const root = resolve(import.meta.dirname, '../../..');
const privateRanges = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  '169.254.0.0/16',
  '::1/128',
  'fc00::/7',
  'fe80::/10',
];
export const demoHomes = ['home', 'cluster'] as const;
export type DemoHome = (typeof demoHomes)[number];
export const settingNames = [
  'HOST',
  'PORT',
  'DATA',
  'LOG',
  'URL',
  'PROXIES',
  'SECRET',
  'DEMO',
  'OFFLINE',
  'KUBECONFIG',
  'LOGOS',
  'READ_ONLY',
  'SITE',
];

export const rangesOf = (ranges: string[]): BlockList => {
  const list = new BlockList();
  for (const range of ranges) {
    const [address = '', size] = range.split('/');
    const version = isIP(address);
    const bits = size === undefined ? (version === 4 ? 32 : 128) : Number(size);
    if (!version || !Number.isInteger(bits) || bits < 0 || bits > (version === 4 ? 32 : 128))
      throw new Error(`"${range}" is not an address or range`);
    list.addSubnet(address, bits, version === 4 ? 'ipv4' : 'ipv6');
  }
  return list;
};
export const privateAddresses = rangesOf(privateRanges);

const buildOf = (site: string) => {
  try {
    return createHash('sha256')
      .update(readFileSync(join(site, 'index.html')))
      .digest('hex')
      .slice(0, 12);
  } catch {
    return 'none';
  }
};
export const readConfig = (env: NodeJS.ProcessEnv): Config => {
  const faults: string[] = [];
  const at = <T>(name: string, fallback: T, read: (value: string) => T): T => {
    const file = env[`${product.prefix}${name}_FILE`]?.trim();
    try {
      const value = (env[product.prefix + name] || (file && readFileSync(file, 'utf8')) || '').trim();
      if (!value) return fallback;
      return read(value);
    } catch (error) {
      faults.push(`${product.prefix}${name}: ${messageOf(error)}`);
      return fallback;
    }
  };
  const flag = (value: string) => {
    if (/^(1|true|on|yes)$/i.test(value)) return true;
    if (/^(0|false|off|no)$/i.test(value)) return false;
    throw new Error(`"${value}" must be on or off`);
  };
  const demoHome = (value: string): DemoHome | null => {
    const home = demoHomes.find((name) => name === value.toLowerCase());
    if (home) return home;
    if (!/^(1|0|true|false|on|off|yes|no)$/i.test(value))
      throw new Error(`"${value}" must be on, off, home or cluster`);
    return flag(value) ? 'home' : null;
  };
  const secret = (value: string) => {
    if (value.length < 16) throw new Error('must have at least 16 characters');
    return value;
  };
  const config: Config = {
    host: at('HOST', '::', (value) => value),
    port: at('PORT', 7456, (value) => {
      const port = Number(value);
      if (!Number.isInteger(port) || port < 0 || port > 65535)
        throw new Error(`"${value}" must be a port from 1 to 65535`);
      return port;
    }),
    data: at(
      'DATA',
      existsSync('/.dockerenv') || env.KUBERNETES_SERVICE_HOST ? '/data' : join(root, '.data'),
      (value) => resolve(value),
    ),
    logLevel: at('LOG', 'info' as LogLevel, (value) => {
      const level = logLevels.find((name) => name === value.toLowerCase());
      if (!level) throw new Error(`"${value}" must be one of ${logLevels.join(', ')}`);
      return level;
    }),
    url: at<string | null>('URL', null, (value) => {
      const url = URL.canParse(value) ? new URL(value) : null;
      if (!url || !/^https?:$/.test(url.protocol))
        throw new Error(`"${value}" must be an address like https://home.example.com`);
      if (url.search || url.hash || url.username)
        throw new Error('must be a plain address like https://home.example.com');
      return url.origin + url.pathname.replace(/\/+$/, '');
    }),
    proxies: at('PROXIES', privateAddresses, (value) =>
      /^none$/i.test(value) ? new BlockList() : rangesOf(value.split(/[\s,]+/).filter(Boolean)),
    ),
    secret: at<string | null>('SECRET', null, secret),
    demo: at<DemoHome | null>('DEMO', null, demoHome),
    kubeconfig: at<string | null>('KUBECONFIG', null, (value) => resolve(value)),
    readOnly: at('READ_ONLY', false, flag),
    offline: at('OFFLINE', false, flag),
    logos: at('LOGOS', true, flag),
    site: at('SITE', join(root, 'apps/web/out'), (value) => resolve(value)),
    version: product.version,
    build: '',
  };
  config.build = buildOf(config.site);
  if (faults.length)
    throw new StartFault(
      `The settings in the environment are not correct.\n${faults.map((fault) => `  ${fault}`).join('\n')}`,
    );
  return config;
};

export const unknownNames = (env: NodeJS.ProcessEnv) =>
  Object.keys(env).filter(
    (name) =>
      name.startsWith(product.prefix) &&
      !settingNames.includes(name.slice(product.prefix.length).replace(/_FILE$/, '')),
  );
