import type { app, Draft, update } from '@labstead/sdk';
import { dsm, maybe } from './dsm.ts';
import type { NasLab } from './options.ts';
import type { Offer, Package, Upgrade } from './shapes.ts';
import { versionOf } from './version.ts';

type UpdateItem = Draft<typeof update>;
type App = Draft<typeof app>;

const SYSTEM = 'system';
const INSTALLATION = 'SYNO.Core.Package.Installation';
const LONGEST = 30 * 60_000;
const LONGEST_NOTES = 3000;
const PREFIX = 'package/';
const engines = ['ContainerManager', 'Docker'];
const leftOut = /backup|snapshot|replic|hyper ?vault/i;

const logos: Record<string, string> = {
  SynologyPhotos: 'synology-photos',
  SurveillanceStation: 'synology-surveillance-station',
  DownloadStation: 'synology-download-station',
  SynologyDrive: 'synology-drive',
  VideoStation: 'synology-video-station',
  AudioStation: 'synology-audio-station',
  PlexMediaServer: 'plex',
  CloudSync: 'synology-cloud-sync',
  MailPlusServer: 'synology-mail-plus',
};

const readPackages = async (lab: NasLab, additional: string[]) =>
  (await dsm<{ packages: Package[] }>(lab, 'SYNO.Core.Package', 'list', { version: 2, additional })).packages;

const states: Record<string, App['state']> = { running: 'running', starting: 'starting', stop: 'stopped' };

export function appItem({ id, name, version, additional }: Package): App {
  const state = states[additional?.status ?? ''] ?? 'down';
  return {
    id: PREFIX + id,
    name,
    state,
    machine: SYSTEM,
    machines: [SYSTEM],
    platform: SYSTEM,
    origin: 'service',
    version,
    about: additional?.description?.split(/(?<=\.)\s/)[0]?.slice(0, 160),
    logo: logos[id] ?? 'synology',
    cannot: ['logs', state === 'running' ? 'start' : 'stop', 'restart'],
  };
}

const isApp = ({ id, name, additional }: Package) =>
  additional?.startable === true &&
  additional.install_type !== 'system' &&
  Boolean(additional.dsm_apps?.trim()) &&
  !engines.includes(id) &&
  !leftOut.test(`${id} ${name}`);

export const collectPackages = async (lab: NasLab): Promise<App[]> => {
  const wanted = ['status', 'startable', 'install_type', 'dsm_apps', 'description'];
  return ((await maybe(readPackages(lab, wanted))) ?? []).filter(isApp).map(appItem);
};

export const isPackage = (id: string) => id.startsWith(PREFIX);

export async function changePackage(lab: NasLab, item: string, method: 'start' | 'stop') {
  const id = item.slice(PREFIX.length);
  await dsm(lab, 'SYNO.Core.Package.Control', method, { id, timeout: '90s' });
  const wanted = method === 'start' ? 'running' : 'stop';
  for (let round = 0; round < 30; round++) {
    const found = (await readPackages(lab, ['status'])).find((one) => one.id === id);
    if (found?.additional?.status === wanted) {
      lab.refresh('apps');
      return;
    }
    await lab.sleep('2s');
  }
  throw new Error(method === 'start' ? 'The package did not start' : 'The package did not stop');
}

const numbers = (version: string) => version.split(/\D+/).filter(Boolean).map(Number);
export function isNewer(next: string, now: string): boolean {
  const [a, b] = [numbers(next), numbers(now)];
  for (let at = 0; at < Math.max(a.length, b.length); at++) {
    const gap = (a[at] ?? 0) - (b[at] ?? 0);
    if (gap !== 0) return gap > 0;
  }
  return false;
}

const sizes = ['major', 'minor', 'patch'] as const;
export const sizeOf = (from: string, to: string): UpdateItem['size'] => {
  const [old, next] = [numbers(from), numbers(to)];
  return sizes[next.findIndex((part, index) => part !== old[index])] ?? 'build';
};

const plain = (html: string) =>
  html
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|h\d|ol|ul)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n\s*\n/g, '\n')
    .trim()
    .slice(0, LONGEST_NOTES);

const readOffers = async (lab: NasLab, force: boolean) =>
  (
    await dsm<{ packages: Offer[] }>(lab, 'SYNO.Core.Package.Server', 'list', {
      version: 2,
      blforcereload: force,
      blloadothers: false,
      timeout: '60s',
    })
  ).packages;

const isQuiet = (offer: Offer) => offer.qupgrade === true || offer.silent_upgrade === true;
const mayInstall = (offer: Offer) => isQuiet(offer) && Boolean(offer.link && offer.md5);

function packageUpdate(one: Package, offer: Offer): UpdateItem {
  return {
    id: PREFIX + one.id,
    name: one.name,
    app: isApp(one) ? PREFIX + one.id : undefined,
    state: 'ready',
    type: 'app',
    installed: one.version,
    available: offer.version,
    size: sizeOf(one.version, offer.version),
    machine: SYSTEM,
    affects: isApp(one) ? [PREFIX + one.id] : undefined,
    notes: offer.changelog ? plain(offer.changelog) : undefined,
    download: offer.size,
    needs: [
      'restart',
      'oneway',
      ...(offer.is_security_version ? (['security'] as const) : []),
      ...(engines.includes(one.id) ? (['outage'] as const) : []),
    ],
    undo: false,
    ...(mayInstall(offer)
      ? {}
      : { cannot: ['updates'], problem: 'This package asks questions. Update it in Package Center' }),
  };
}

async function systemUpdate(lab: NasLab): Promise<UpdateItem[]> {
  const [info, answer] = await Promise.all([
    dsm<{ version_string: string }>(lab, 'SYNO.DSM.Info', 'getinfo', { version: 2 }),
    maybe(
      dsm<Upgrade & { update?: Upgrade }>(lab, 'SYNO.Core.Upgrade.Server', 'check', {
        user_reading: true,
        need_auto_smallupdate: true,
        need_promotion: true,
        timeout: '60s',
      }),
    ),
  ]);
  const next = answer?.update ?? answer;
  if (!next?.available || !next.version) return [];
  const [installed, available] = [versionOf(info.version_string), versionOf(next.version)];
  return [
    {
      id: SYSTEM,
      name: 'DSM',
      logo: 'synology-dsm',
      state: 'ready',
      type: 'appliance',
      installed,
      available,
      size: sizeOf(installed, available),
      machines: [SYSTEM],
      needs: [
        'oneway',
        ...(next.reboot && next.reboot !== 'no' ? (['reboot', 'outage'] as const) : []),
        ...(next.version_details?.isSecurityVersion ? (['security'] as const) : []),
      ],
      undo: false,
      cannot: ['updates'],
      problem: 'Install it in DSM under Control Panel, Update & Restore',
    },
  ];
}

export async function collectUpdates(lab: NasLab) {
  const [system, installed, offers] = await Promise.all([
    systemUpdate(lab),
    maybe(readPackages(lab, ['startable', 'install_type', 'dsm_apps'])),
    maybe(readOffers(lab, true)),
  ]);
  const byId = new Map((offers ?? []).filter(({ beta }) => !beta).map((offer) => [offer.id, offer]));
  return {
    update: [
      ...system,
      ...(installed ?? []).flatMap((one) => {
        const offer = byId.get(one.id);
        return offer && isNewer(offer.version, one.version) ? [packageUpdate(one, offer)] : [];
      }),
    ],
  };
}

interface Queue {
  queue?: { pkg?: string }[] | string[];
  non_exist_pkgs?: unknown[] | null;
  conflicted_pkgs?: unknown[] | null;
  broken_pkgs?: unknown[] | null;
  replaced_pkgs?: unknown[] | null;
  paused_pkgs?: unknown[] | null;
}

async function checkQueue(lab: NasLab, id: string, version: string) {
  const plan = await dsm<Queue>(lab, INSTALLATION, 'get_queue', {
    pkgs: [{ pkg: id, operation: 'install', version, beta: false }],
  });
  const others = [
    ...(plan.queue ?? []).map((one) => (typeof one === 'string' ? one : one.pkg)).filter((one) => one !== id),
    ...(plan.non_exist_pkgs ?? []),
    ...(plan.conflicted_pkgs ?? []),
    ...(plan.broken_pkgs ?? []),
    ...(plan.replaced_pkgs ?? []),
    ...(plan.paused_pkgs ?? []),
  ];
  if (others.length > 0) throw new Error('Other packages have to change too. Update this package in Package Center');
}

export async function installPackage(lab: NasLab, item: string): Promise<void> {
  const id = item.slice(PREFIX.length);
  lab.step('Checking…');
  const [installed, offers] = await Promise.all([readPackages(lab, ['status']), readOffers(lab, true)]);
  const now = installed.find((one) => one.id === id);
  const offer = offers.find((one) => one.id === id && !one.beta);
  if (!now) throw new Error('This package is no longer installed');
  if (!offer || !isNewer(offer.version, now.version)) {
    lab.refresh('updates');
    return;
  }
  if (!mayInstall(offer)) throw new Error('This package asks questions. Update it in Package Center');
  await checkQueue(lab, id, offer.version);
  const { volume_path: volume } = await dsm<{ volume_path?: string }>(lab, INSTALLATION, 'check', { version: 2, id });
  await dsm(lab, INSTALLATION, 'upgrade', {
    name: id,
    url: offer.link,
    checksum: offer.md5,
    filesize: offer.size,
    type: offer.type ?? 0,
    beta: false,
    is_syno: true,
    blqinst: true,
    installrunpackage: now.additional?.status !== 'stop',
    volume_path: volume ?? '',
  });
  const end = Date.now() + LONGEST;
  for (let isOver = false; Date.now() < end; ) {
    await lab.sleep('3s');
    const found = (await readPackages(lab, ['status'])).find((one) => one.id === id);
    if (
      found &&
      !isNewer(offer.version, found.version) &&
      !/upgrading|installing/.test(found.additional?.status ?? '')
    ) {
      lab.note(`${now.name} ${found.version}`);
      lab.refresh();
      return;
    }
    if (isOver && found && !/upgrading|installing/.test(found.additional?.status ?? ''))
      throw new Error('DSM did not install the update. Package Center shows why');
    const status = await maybe(
      dsm<{ finished?: boolean; installing?: boolean; progress?: number }>(lab, INSTALLATION, 'status', {
        task_id: `@SYNOPKG_DOWNLOAD_${id}`,
      }),
    );
    isOver = status === undefined || status.finished === true;
    if (status?.installing) lab.step('Installing…');
    else if (status?.progress !== undefined) lab.step('Downloading…', Math.min(100, status.progress * 100));
  }
  throw new Error('The update was not ready after 30 minutes');
}
