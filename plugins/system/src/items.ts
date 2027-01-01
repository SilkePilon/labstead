import type { Draft, update } from '@labstead/sdk';
import type { Checked, System } from './answer.ts';
import type { Driver, Package } from './driver.ts';
import { drivers } from './drivers/index.ts';
import type { News, Release } from './releases.ts';

export type Scope = 'all' | 'security';
export interface Known {
  checked: Checked;
  checkedAt: number;
  refreshedAt: number;
  sets: Record<string, { print: string; day: string }>;
  release?: Release;
  news?: News[];
}
export interface Busy {
  driver: string;
  work: 'install' | 'undo';
  startedAt: number;
  progress?: number;
}

type Pending = Checked['pending'][string];
type Update = Draft<typeof update>;
const DAY = 86_400_000;
const dayOf = (time: number) => new Date(time).toISOString().slice(0, 10);

const kernels =
  /^(linux-(image|generic|headers|raspi|lts|hardened|zen|rt|virt).*|linux\d*(\.\d+)?|linux-(lts|virt|rpi)|kernel(-(core|default|modules|rt|uek).*)?|(proxmox|pve)-kernel.*|raspberrypi-kernel|(intel|amd64)-(ucode|microcode)|microcode_ctl|ucode-.*)$/;
const core = /^(systemd|glibc|dbus(-broker|-daemon)?|linux-firmware)$/;
const asksReboot = (driver: Driver, { name }: Package) =>
  kernels.test(name) || (['dnf', 'zypper'].includes(driver.id) && core.test(name));

export const pick = (packages: Package[], scope: Scope, driver: Driver) =>
  scope === 'security' && driver.onlySecurity ? packages.filter(({ security }) => security) : packages;

const isWaiting = (pending: Pending, packages: Package[]) => packages.length > 0 || pending.available !== undefined;
const printOf = (pending: Pending) =>
  pending.packages.map(({ name, available }) => `${name} ${available}`).join('\n') || String(pending.available ?? '');

export function setsOf(checked: Checked, before: Known['sets'], now: number): Known['sets'] {
  return Object.fromEntries(
    Object.entries(checked.pending).map(([id, pending]) => {
      const print = printOf(pending);
      const old = before[id];
      return [id, old?.print === print ? old : { print, day: dayOf(now) }];
    }),
  );
}

export const nameOf = (system: System, driver: Driver) =>
  driver.type === 'firmware' || driver.name !== driver.name.toLowerCase() || driver.id === 'snap'
    ? driver.name.charAt(0).toUpperCase() + driver.name.slice(1)
    : `${system.name} ${driver.name}`;

function versionsOf(pending: Pending, day: string): { installed: string; available: string } {
  if (pending.available !== undefined) return { installed: pending.installed ?? '', available: pending.available };
  const installed = pending.touched ? dayOf(pending.touched) : dayOf(Date.parse(day) - DAY);
  return { installed, available: installed >= day ? `${day} (${pending.packages.length})` : day };
}

const moving = ({ name, installed, available }: Package) =>
  installed ? `${name} ${installed} to ${available}` : `${name} ${available}`;

function notesOf(packages: Package[], pending: Pending, news: News[]): string | undefined {
  const lines = [
    ...news.map(({ title }) => `News: ${title}`),
    ...packages
      .filter(({ name }) => kernels.test(name))
      .slice(0, 4)
      .map(moving),
  ];
  if (pending.held?.length) lines.push(`Held back: ${pending.held.slice(0, 8).join(', ')}`);
  return lines.join('\n') || undefined;
}

export function updatesOf(
  machine: string,
  known: Known,
  scope: Scope,
  busy: Busy | undefined,
  covered: boolean,
): Update[] {
  const { system, pending: all } = known.checked;
  const updates: Update[] = [];
  for (const driver of drivers) {
    const pending = all[driver.id];
    if (!pending || (covered && driver.type !== 'firmware')) continue;
    const packages = pick(pending.packages, scope, driver);
    const working = busy?.driver === driver.id ? busy : undefined;
    if (!isWaiting(pending, packages) && !working) continue;
    const secure = packages.filter(({ security }) => security).length;
    const restarts = pending.reboot || packages.some((one) => asksReboot(driver, one));
    const touched = pending.touched ?? 0;
    const news = driver.id === 'pacman' ? (known.news ?? []).filter(({ at }) => at > touched) : [];
    const needs: NonNullable<Update['needs']> = [];
    if (secure > 0 || pending.fixes) needs.push('security');
    if (restarts) needs.push('reboot');
    if (news.length > 0) needs.push('breaking');
    const may = driver.install !== undefined && pending.allowed;
    updates.push({
      id: `${machine}:${driver.id}`,
      name: nameOf(system, driver),
      machine,
      machines: [machine],
      state: working ? (working.work === 'undo' ? 'rollingBack' : 'installing') : 'scheduled',
      type: driver.type === 'packages' ? 'packages' : driver.type,
      ...versionsOf(pending, known.sets[driver.id]?.day ?? dayOf(known.checkedAt)),
      size: driver.type === 'packages' ? 'packages' : 'build',
      source: driver.id,
      tracking: 'channel',
      checkedAt: known.refreshedAt,
      needs,
      notes: notesOf(packages, pending, news),
      notesLink: news[0]?.link ?? driver.docs,
      packages: packages.map(({ name, installed, available, security }) => ({ name, installed, available, security })),
      fixes: pending.fixes ?? (secure || undefined),
      severity: pending.severity,
      download: packages.length === pending.packages.length ? pending.download || undefined : undefined,
      undo: driver.undo !== undefined,
      problem: may
        ? pending.problem
        : driver.install
          ? 'Root rights are needed to install this'
          : 'Only information. Install it on the machine',
      ...(may ? {} : { cannot: ['updates'] }),
      ...(working ? { startedAt: working.startedAt, progress: working.progress } : {}),
    } as Update);
  }
  const { release } = known;
  if (release)
    updates.push({
      id: `${machine}:release`,
      name: system.name,
      machine,
      machines: [machine],
      state: 'review',
      type: 'platform',
      installed: release.installed,
      available: release.available,
      size: 'major',
      checkedAt: known.refreshedAt,
      needs: ['breaking', 'reboot', 'oneway'],
      notes: release.notes,
      notesLink: release.link,
      undo: false,
      problem: 'Only information. Install it on the machine',
      cannot: ['updates'],
    } as Update);
  return updates.map(
    (one) => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== undefined)) as Update,
  );
}
