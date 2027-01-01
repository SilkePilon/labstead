import { seedOf } from './noise.ts';

export interface Story {
  type: string;
  name: string;
  image: string;
  from: string;
  to: string;
  megabytes?: number;
  machines?: readonly string[];
  packages?: readonly (readonly [name: string, installed: string, available: string, ...rest: unknown[]])[];
  fails?: string;
}
export interface Said {
  download: string[];
  install: string[];
  start: string[];
}

const LAYERS = 6;
const hex = (text: string, length: number) =>
  Array.from({ length: Math.ceil(length / 8) }, (_, i) => seedOf(`${text} ${i}`).toString(16).padStart(8, '0'))
    .join('')
    .slice(0, length);
const plainName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

export function pullLines({ image, to, megabytes = 120 }: Story): string[] {
  const path = image.replace(/^(docker\.io|ghcr\.io|lscr\.io|quay\.io)\//, '');
  const layers = Array.from({ length: LAYERS }, (_, i) => {
    const id = hex(`${image} ${i} ${i < 2 ? '' : to}`, 12);
    const share = [0, 0, 0.58, 0.3, 0.1, 0.02][i]! * megabytes;
    return i < 2 ? `${id}: Already exists` : `${id}: Pull complete (${share.toFixed(1)} MB)`;
  });
  return [
    `${to}: Pulling from ${path}`,
    ...layers,
    `Digest: sha256:${hex(`${image} ${to}`, 64)}`,
    `Status: Downloaded newer image for ${image}:${to}`,
  ];
}

function containerLines({ name, to, fails }: Story): string[] {
  const id = plainName(name);
  const begun = [`Container ${id} Stopped`, `Container ${id} Recreated`, `Container ${id} Started`];
  if (fails)
    return [
      ...begun,
      `${id}  | Starting ${name} ${to}`,
      `${id}  | Waiting for the database on port 5432`,
      `${id}  | WARNING: connection refused, trying again in 5 seconds`,
      `${id}  | ERROR: connection refused after 3 attempts`,
      `${id}  | exited with code 1`,
    ];
  return [
    ...begun,
    `Health of ${id}: starting`,
    `Health of ${id}: healthy`,
    `${id}  | Starting ${name} ${to}`,
    `${id}  | Configuration loaded`,
    `${id}  | Database is up to date`,
    `${id}  | Listening on port ${3000 + (seedOf(id) % 5000)}`,
  ];
}

function packageLines({ packages = [], megabytes = 120 }: Story): Said {
  const file = (name: string, version: string) => `${name}_${version}_amd64.deb`;
  return {
    download: [
      'Hit:1 http://deb.debian.org/debian trixie InRelease',
      'Get:2 http://security.debian.org/debian-security trixie-security InRelease [43.4 kB]',
      'Reading package lists...',
      `${packages.length} upgraded, 0 newly installed, 0 to remove and 0 not upgraded.`,
      `Need to get ${megabytes} MB of archives.`,
      ...packages.map(([name, , to], i) => `Get:${i + 3} http://deb.debian.org/debian trixie/main amd64 ${name} ${to}`),
      `Fetched ${megabytes} MB in ${Math.max(2, Math.round(megabytes / 28))}s (28.1 MB/s)`,
    ],
    install: [
      ...packages.flatMap(([name, from, to]) => [
        `Preparing to unpack .../${file(name, to)} ...`,
        `Unpacking ${name} (${to}) over (${from}) ...`,
      ]),
      ...packages.map(([name, , to]) => `Setting up ${name} (${to}) ...`),
      ...(packages.some(([name]) => name.startsWith('linux-image'))
        ? ['W: Possible missing firmware /lib/firmware/rtl_nic/rtl8126a-3.fw for module r8169']
        : []),
      'Processing triggers for libc-bin (2.41-12) ...',
    ],
    start: [],
  };
}

const machineLines = (machine: string, to: string) => [
  `${machine}: cordoned`,
  `${machine}: + upgrade`,
  `${machine}: Verified binary checksum`,
  `${machine}: Successfully upgraded to ${to}`,
  `${machine} runs ${to}`,
];

export function sayingOf(story: Story): Said {
  const { type, name, to, machines = [] } = story;
  const id = plainName(name);
  if (type === 'packages') return packageLines(story);
  if (type === 'platform')
    return { download: [], install: machines.flatMap((machine) => machineLines(machine, to)), start: [] };
  if (type === 'chart')
    return {
      download: [`Pulled: registry.example.com/charts/${id}:${to}`],
      install: [`Release "${id}" has been upgraded. Happy Helming!`, 'STATUS: deployed'],
      start: [
        `Deployment ${id}: ScalingReplicaSet, Scaled up replica set ${id}-${hex(id, 9)} from 0 to 1`,
        `Pod ${id}-${hex(id, 9)}-x7k2p: Pulled, Container image already present on machine`,
        `Pod ${id}-${hex(id, 9)}-x7k2p: Started, Container started`,
      ],
    };
  if (type === 'firmware' || type === 'appliance')
    return {
      download: [`Downloading ${name} ${to}`],
      install: [`Writing ${name} ${to}`, 'Successfully installed'],
      start: [],
    };
  return { download: pullLines(story), install: [], start: containerLines(story) };
}
