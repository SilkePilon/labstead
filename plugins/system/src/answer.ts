import type { Pending } from './driver.ts';
import { drivers } from './drivers/index.ts';

export interface System {
  id: string;
  name: string;
  version: string;
  codename?: string;
  host: string;
  kernel: string;
  root: boolean;
  proxmox: boolean;
  container: boolean;
  reboot: boolean;
}
export interface Checked {
  system: System;
  stamp: string;
  pending: Record<string, Pending & { allowed: boolean; touched?: number }>;
}

const unreachable =
  /^(W: (Failed to fetch|Some index files)|E: Failed to fetch|Error: Failed to download metadata|Failed to download metadata|>>> (Curl error|Status code)|error: failed to (synchronize|retrieve)|WARNING: .*(temporary error|network error|DNS|No such file)|ERROR: \[reposync\]|pkg: .*(No address record|Name does not resolve|host not found|Transient resolver)|Repository '.*' is invalid|Problem retrieving files|Could not (resolve|retrieve))/im;

const unquote = (text: string | undefined) => text?.replace(/^"(.*)"$/, '$1');

export function readSystem(text: string): System {
  const words = new Map(
    text.split('\n').flatMap((line): [string, string][] => {
      const at = line.indexOf(' ');
      return at > 0 ? [[line.slice(0, at), unquote(line.slice(at + 1))!]] : [];
    }),
  );
  const isDebian = words.get('ID') === 'debian' && /^\d/.test(words.get('debian') ?? '');
  return {
    id: words.get('ID') ?? 'unknown',
    name: (words.get('NAME') ?? 'System').replace(/ GNU\/Linux$| Linux$/, ''),
    version: (isDebian ? words.get('debian') : words.get('VERSION_ID')) ?? '',
    codename: words.get('VERSION_CODENAME'),
    host: (words.get('host') ?? '').split('.')[0]!,
    kernel: words.get('kernel') ?? '',
    root: words.get('user') === '0',
    proxmox: words.has('proxmox'),
    container: words.has('container'),
    reboot: words.has('reboot'),
  };
}

const withReach = (pending: Pending, body: string): Pending =>
  unreachable.test(body) ? { problem: 'The package servers do not answer', ...pending, unreachable: true } : pending;

const cut = (text: string) => {
  const found = new Map<string, string>();
  const marks = [...text.matchAll(/^@([a-z]+)(?: (.*))?$/gm)];
  for (const [at, mark] of marks.entries()) {
    const end = marks[at + 1]?.index ?? text.length;
    found.set(
      mark[1] === 'driver' ? `driver ${mark[2]}` : mark[1]!,
      mark[1] === 'stamp' ? mark[2]! : text.slice(mark.index + mark[0].length, end),
    );
  }
  return found;
};

export function readCheck(text: string): Checked | 'same' {
  const sections = cut(text);
  if (sections.has('same')) return 'same';
  if (!sections.has('done')) throw new Error('The check for updates ended too early');
  const pending: Checked['pending'] = {};
  for (const driver of drivers) {
    const body = sections.get(`driver ${driver.id}`);
    if (body === undefined) continue;
    try {
      const touched = Number(/^=touched\n(\d+)$/m.exec(body)?.[1]) * 1000;
      pending[driver.id] = {
        ...withReach(driver.read(body), body),
        allowed: !body.includes('\n=denied\n'),
        ...(touched > 0 ? { touched } : {}),
      };
    } catch {
      pending[driver.id] = {
        packages: [],
        allowed: false,
        problem: 'The answer of the package manager is not readable',
      };
    }
  }
  return {
    system: readSystem(sections.get('facts') ?? ''),
    stamp: sections.get('stamp') ?? '',
    pending,
  };
}
