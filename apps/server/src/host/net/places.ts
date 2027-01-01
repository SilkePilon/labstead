import { HostError } from '@labstead/sdk/runtime';
import { bare, isLocalHost, readAddress, showPlace } from './addresses.ts';

export interface Place {
  host: string;
  port: number;
  anywhere: boolean;
  named?: boolean;
  typed?: boolean | undefined;
}
interface Entry {
  matches(host: string, port: number): boolean;
  anywhere: boolean;
  named?: boolean;
  typed?: boolean;
}

const webPorts = [80, 443];
const portOf = (text: string | undefined) => (text ? [Number(text)] : undefined);
const fits = (ports: number[] | undefined, port: number) => ports === undefined || ports.includes(port);

function typedEntries(value: string, port: string | undefined, typed: boolean): Entry[] {
  return value
    .split(/[\s,]+/)
    .filter(Boolean)
    .flatMap((part) => {
      const address = readAddress(part);
      if (!address?.host) return [];
      const ports = portOf(port) ?? (address.port === undefined ? undefined : [address.port]);
      return [
        { matches: (host, wanted) => host === address.host && fits(ports, wanted), anywhere: true, named: true, typed },
      ];
    });
}

function readEntry(text: string, fields: Record<string, string>): Entry[] {
  const placeholder = /^(?:[a-z]+:\/\/)?\{(\w+)\}(?::(\d+))?$/i.exec(text);
  if (placeholder) return typedEntries(fields[placeholder[1]!] ?? '', placeholder[2], true);
  const [, name = '', port] = /^(?:[a-z]+:\/\/)?(\[[^\]]+\]|[^:/]+)(?::(\d+))?(?:\/.*)?$/i.exec(text) ?? [];
  const host = bare(name);
  if (host === 'local')
    return [{ matches: (to, wanted) => isLocalHost(to) && fits(portOf(port), wanted), anywhere: true }];
  const ports = portOf(port) ?? webPorts;
  if (host === '*') return [{ matches: (to, wanted) => !isLocalHost(to) && fits(ports, wanted), anywhere: false }];
  if (host.startsWith('*.')) {
    return [
      { matches: (to, wanted) => to.endsWith(host.slice(1)) && fits(ports, wanted), anywhere: isLocalHost(host) },
    ];
  }
  return [{ matches: (to, wanted) => to === host && fits(ports, wanted), anywhere: isLocalHost(host), named: true }];
}

export class Places {
  #entries: Entry[];

  constructor(address: string | undefined, reach: string[], fields: Record<string, string>, typed = false) {
    this.#entries = [
      ...(address ? typedEntries(address, undefined, typed) : []),
      ...reach.flatMap((text) => readEntry(text, fields)),
    ];
  }

  find(name: string, port: number): Place {
    const host = bare(name);
    const entry = this.#entries.find((candidate) => candidate.matches(host, port));
    if (!entry) {
      throw new HostError('blocked', `${showPlace(host, port)} is not in the list of addresses of this plugin`);
    }
    return { host, port, anywhere: entry.anywhere, named: entry.named === true, typed: entry.typed === true };
  }
}
