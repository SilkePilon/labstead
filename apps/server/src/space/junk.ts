import type { Item } from '@labstead/sdk';
import type { Actor } from '../core.ts';
import type { Hands } from './machine.ts';
import { isDownload, isPersonal, plainName } from './paths.ts';
import type { RootPlan } from './roots.ts';
import { isPlain } from './script/index.ts';
import type { FileRow } from './script/read.ts';
import type { JunkFile, JunkGroups, Store, StoredUnit } from './store.ts';

const DAY = 86_400_000;
const REST = 30 * DAY;
const MOST_PROOFS = 300;
const PROOF_SECONDS = 900;

export const wasteOf = (units: StoredUnit[]) => {
  const groups: Required<Pick<JunkGroups, 'logs' | 'packages' | 'crashes'>> = { logs: [], packages: [], crashes: [] };
  const maybe: JunkFile[] = [];
  for (const { path, type, bytes, size, changed } of units.flatMap((unit) => unit.junk)) {
    if (!isPlain(path) || (type !== 'packages' && isPersonal(path))) continue;
    const file: JunkFile = { way: type === 'packages' ? 'inside' : 'file', path, bytes, size, changed };
    if (type === 'maybe') maybe.push(file);
    else groups[type].push(file);
  }
  groups.packages = groups.packages.filter((file) => file.bytes >= 1e6);
  return { groups, maybe };
};

export const twinsOf = (units: StoredUnit[], plan: RootPlan, now: number, active: ReadonlySet<string>) => {
  const timed = new Set(plan.mounts.filter((mount) => mount.fresh).map((mount) => mount.path));
  const files = units.flatMap((unit) => unit.files.map((file) => ({ ...file, mount: unit.mount })));
  const kept = new Map<number, FileRow>();
  for (const file of files) if (!isDownload(file.path) && isPlain(file.path)) kept.set(file.size, file);
  const inUse = (path: string) => path.split('/').some((part) => active.has(plainName(part)));
  return files.flatMap((file) => {
    const twin = kept.get(file.size);
    const rested = now - file.changed > REST && timed.has(file.mount);
    if (!twin || !rested || !isDownload(file.path) || isPersonal(file.path) || !isPlain(file.path)) return [];
    return inUse(file.path) ? [] : [{ file, twin }];
  });
};

export const activeNames = (downloads: Item[]) =>
  new Set(downloads.map((one) => plainName(one.name)).filter((name) => name.length > 2));

export const findJunk = async (
  { hands, store, now, actor }: { hands: Hands; store: Store; now: number; actor: Actor },
  plan: RootPlan,
  units: StoredUnit[],
  downloads: Item[],
): Promise<JunkGroups> => {
  const { groups, maybe } = wasteOf(units);
  const twins = twinsOf(units, plan, now, activeNames(downloads));
  const copies: JunkFile[] = [];
  const open: typeof twins = [];
  const add = ({ file: { path, bytes, size, changed }, twin }: (typeof twins)[number]) =>
    copies.push({ way: 'file', path, bytes, size, changed, twin: twin.path });
  for (const pair of twins) {
    const { file } = pair;
    const proof = store.proofs.get(plan.id, file.path);
    const same = proof && proof.size === file.size && proof.changed === file.changed;
    const untouched = same && proof.read === file.read;
    if (!untouched && now - file.read <= REST) continue;
    if (!untouched) open.push(pair);
    else if (proof.yes) add(pair);
  }
  const pairs = open.sort((a, b) => b.file.bytes - a.file.bytes).slice(0, MOST_PROOFS);
  const lines = [
    ...pairs.map(({ file, twin }) => `copy\t${file.size}\t${file.path}\t${twin.path}`),
    ...maybe.slice(0, MOST_PROOFS).map(({ path }) => `core\t0\t${path}\t`),
  ];
  if (lines.length) {
    const byPath = new Map(pairs.map((pair) => [pair.file.path, pair]));
    const cores = new Map(maybe.map((file) => [file.path, file]));
    for await (const row of hands.run(plan.machine, 'prove', { PAIRS: lines.join('\n') }, actor, PROOF_SECONDS)) {
      if (row.row !== 'proof') continue;
      const pair = byPath.get(row.path);
      if (pair) {
        const { file } = pair;
        store.proofs.save(plan.id, file.path, now, {
          yes: row.yes,
          size: file.size,
          changed: file.changed,
          read: row.read,
        });
        if (row.yes) add(pair);
      } else if (row.yes && cores.has(row.path)) groups.crashes.push(cores.get(row.path)!);
    }
  }
  const all: JunkGroups = { ...groups, downloads: copies };
  return Object.fromEntries(Object.entries(all).filter(([, files]) => files.length));
};

export const junkNames = {
  logs: { name: 'Old logs', reason: 'Rotated more than 30 days ago', returns: false },
  packages: { name: 'Package caches', reason: 'Downloaded again when needed', returns: true },
  crashes: { name: 'Crash dumps', reason: 'Left behind by crashed programs', returns: false },
  downloads: { name: 'Finished downloads', reason: 'The same file is in the library', returns: false },
} as const;
export type JunkName = keyof typeof junkNames;
export const junkTypes = Object.keys(junkNames) as JunkName[];
export const bytesOf = (files: JunkFile[] = []) => files.reduce((sum, file) => sum + file.bytes, 0);
