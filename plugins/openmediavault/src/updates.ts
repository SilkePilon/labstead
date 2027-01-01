import type { Draft, update } from '@labstead/sdk';
import { readInformation, versionOf } from './machine.ts';
import type { NasLab } from './options.ts';
import { follow, rpc } from './rpc.ts';
import type { Package } from './shapes.ts';

const SYSTEM = 'system';
const ID = 'packages';
const CORE = 'openmediavault';
const isSecurity = ({ repository = '' }: Package) => /security/i.test(repository);
const isKernel = ({ name }: Package) => /^(linux-image|proxmox-kernel|pve-kernel)-\d/.test(name);

export function updateOf(waiting: Package[], version: string, hostname: string): Draft<typeof update>[] {
  if (waiting.length === 0) return [];
  const core = waiting.find(({ name }) => name === CORE);
  const count = `${waiting.length} ${waiting.length === 1 ? 'package' : 'packages'}`;
  const fixes = waiting.filter(isSecurity).length;
  return [
    {
      id: ID,
      name: `openmediavault on ${hostname}`,
      logo: 'openmediavault',
      machine: SYSTEM,
      machines: [SYSTEM],
      platform: SYSTEM,
      state: 'ready',
      type: 'packages',
      size: 'packages',
      installed: version,
      available: core ? (versionOf(core.version) ?? count) : count,
      source: 'openmediavault and Debian packages',
      needs: [
        ...(fixes > 0 ? (['security'] as const) : []),
        ...(waiting.some(isKernel) ? (['reboot'] as const) : []),
        'oneway',
      ],
      packages: waiting
        .map((one) => ({
          name: one.name,
          ...(one.oldversion ? { installed: one.oldversion } : {}),
          available: one.version,
          ...(isSecurity(one) ? { security: true } : {}),
        }))
        .sort((a, b) => Number(b.security ?? false) - Number(a.security ?? false) || a.name.localeCompare(b.name)),
      fixes,
      download: waiting.reduce((sum, { size }) => sum + Number(size ?? 0), 0) || undefined,
      undo: false,
    },
  ];
}

const readWaiting = (lab: NasLab) =>
  rpc<Package[]>(lab, 'Apt', 'enumerateUpgraded').catch((error: unknown) => {
    if (error instanceof Error && /index of upgradeable packages/i.test(error.message)) return [];
    throw error;
  });

export async function collectUpdates(lab: NasLab) {
  const [waiting, info] = await Promise.all([readWaiting(lab), readInformation(lab)]);
  return { update: updateOf(waiting, versionOf(info.version) ?? '', info.hostname.split('.')[0]!) };
}

export async function searchUpdates(lab: NasLab) {
  await follow(lab, await rpc<string>(lab, 'Apt', 'update'));
  lab.refresh('updates');
}

export async function installUpdates(lab: NasLab) {
  lab.step('Installing…');
  await follow(lab, await rpc<string>(lab, 'Apt', 'upgrade'));
  lab.refresh();
}
