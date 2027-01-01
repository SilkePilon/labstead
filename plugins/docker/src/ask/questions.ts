import { bytes, count, flag, link, number, text, texts, time } from '@labstead/sdk';
import { findTarget, type Held } from '../act/find.ts';
import { readPorts } from '../apps/addresses.ts';
import { readDisk } from '../collect/disk.ts';
import { look } from '../collect/look.ts';
import { owners } from '../collect/owners.ts';
import { each } from '../engine/pool.ts';
import type { AnyLab, Network } from '../engine/types.ts';
import { findComposed, isComposed } from '../setup/read.ts';
import { isSecret } from '../setup/secrets.ts';

interface Asked {
  item?: Held;
}
const given = ({ item }: Asked): Held => {
  if (!item) throw new Error('Choose a container first');
  return item;
};
const nameFor = (name: string) => owners.get(name)?.name;

async function networks(lab: AnyLab) {
  const { units } = await look(lab);
  const all = await lab.get<Network[]>('/networks');
  return all.map(({ Name, Driver, Internal, IPAM }) => ({
    name: Name,
    driver: Driver,
    subnets: (IPAM?.Config ?? []).flatMap(({ Subnet }) => (Subnet ? [Subnet] : [])),
    internal: Internal ?? false,
    containers: units
      .filter(({ details }) => Object.hasOwn(details?.NetworkSettings.Networks ?? {}, Name))
      .map(({ name }) => name),
  }));
}

async function ports(lab: AnyLab) {
  const { units } = await look(lab);
  return units
    .flatMap((unit) =>
      readPorts(unit).flatMap(({ outside, inside, protocol, ip }) =>
        outside
          ? [
              {
                port: outside,
                protocol: protocol.toUpperCase(),
                container: unit.name,
                inside,
                ...(nameFor(unit.name) ? { app: nameFor(unit.name)! } : {}),
                open: !(ip && /^(127\.|::1)/.test(ip)),
              },
            ]
          : [],
      ),
    )
    .sort((one, two) => one.port - two.port);
}

interface Layer {
  CreatedBy: string;
  Created: number;
  Size: number;
}
const command = (line: string) =>
  line
    .replace(/^\/bin\/sh -c (#\(nop\)\s*)?/, '')
    .replace(/\s+/g, ' ')
    .replace(/ # buildkit$/, '')
    .trim()
    .slice(0, 300);

async function layers(lab: AnyLab, asked: Asked) {
  const { main } = await findTarget(lab, given(asked));
  const all = await lab.get<Layer[]>(`/images/${main.seen.ImageID}/history`);
  return all.map(({ CreatedBy, Created, Size }) => ({
    command: command(CreatedBy),
    size: Size,
    ...(Created > 1e9 ? { createdAt: Created * 1000 } : {}),
  }));
}

async function space(lab: AnyLab) {
  const [{ containers, images, volumes }, { units }] = await Promise.all([readDisk(lab, 600_000), look(lab)]);
  const written = new Map(containers.map(({ Id, SizeRw = 0 }) => [Id, SizeRw]));
  const sizes = new Map(images.map(({ Id, Size }) => [Id, Size]));
  const stored = new Map(volumes.map(({ Name, UsageData }) => [Name, Math.max(0, UsageData?.Size ?? 0)]));
  return units
    .map(({ name, seen, details }) => ({
      container: name,
      written: written.get(seen.Id) ?? 0,
      image: sizes.get(seen.ImageID) ?? 0,
      volumes: (details?.Mounts ?? []).reduce((sum, { Name }) => sum + (Name ? (stored.get(Name) ?? 0) : 0), 0),
    }))
    .sort((one, two) => two.written + two.volumes - one.written - one.volumes);
}

const hide = (content: string) =>
  content
    .split('\n')
    .map((line) => {
      const [, start, name = '', value = ''] =
        /^(\s*(?:-\s*)?["']?([A-Za-z_][\w.-]*)["']?\s*[:=]\s*)(\S.*)$/.exec(line) ?? [];
      return start && isSecret(name, value) && !/^["']?\$\{/.test(value) ? `${start}(hidden)` : line;
    })
    .join('\n');

async function composeFile(lab: AnyLab, asked: Asked) {
  const { main, view } = await findTarget(lab, given(asked));
  const found = await findComposed(lab, main, view.units);
  if (!isComposed(found)) throw new Error(found.reason);
  return found.project.sources.map(({ path, text: content }) => ({ path, text: hide(content) }));
}

interface Top {
  Titles: string[];
  Processes: string[][] | null;
}
async function processes(lab: AnyLab, asked: Asked) {
  const { units } = await findTarget(lab, given(asked));
  const running = units.filter(({ seen }) => seen.State === 'running');
  const lists = await each(running, async ({ seen, name }) => {
    const { Titles, Processes } = await lab
      .get<Top>(`/containers/${seen.Id}/top`, { query: { ps_args: '-eo pid,user,pcpu,rss,args' } })
      .catch(() => lab.get<Top>(`/containers/${seen.Id}/top`));
    const at = (row: string[], ...names: string[]) => row[Titles.findIndex((title) => names.includes(title))];
    return (Processes ?? []).map((row) => ({
      command: (at(row, 'COMMAND', 'CMD') ?? '').slice(0, 300),
      user: at(row, 'USER', 'UID') ?? '',
      cpu: Number(at(row, '%CPU')) || 0,
      memory: (Number(at(row, 'RSS')) || 0) * 1024,
      container: name,
    }));
  });
  return lists
    .flat()
    .sort((one, two) => two.cpu - one.cpu || two.memory - one.memory)
    .slice(0, 50);
}

async function imageFacts(lab: AnyLab, asked: Asked) {
  const { main } = await findTarget(lab, given(asked));
  const image = await lab.get(`/images/${main.seen.ImageID}/json`);
  const labels = (image.Config?.Labels ?? {}) as Record<string, string>;
  const source = labels['org.opencontainers.image.source'] ?? labels['org.opencontainers.image.url'];
  return {
    image: main.image,
    digest: String(image.RepoDigests?.[0] ?? image.Id)
      .split('@')
      .at(-1)!,
    size: image.Size as number,
    architecture: `${image.Os}/${image.Architecture}${image.Variant ? `/${image.Variant}` : ''}`,
    ...(image.Created && !String(image.Created).startsWith('0001') ? { createdAt: Date.parse(image.Created) } : {}),
    ...(source && /^https?:\/\//.test(source) ? { source } : {}),
  };
}

const onApp = 'app';
export const questions = {
  networks: {
    what: 'Docker networks with their subnets and the containers in them',
    output: { name: text(), driver: text(), subnets: texts(), internal: flag(), containers: texts() },
    list: true,
    cache: '30s',
    run: networks,
  },
  ports: {
    what: 'Ports of the machine that containers use',
    output: {
      port: number(),
      protocol: text(),
      container: text(),
      app: text({ optional: true }),
      inside: number(),
      open: flag({ what: 'False when only the machine itself can reach it' }),
    },
    list: true,
    cache: '30s',
    run: ports,
  },
  space: {
    what: 'Disk space of every container: written files, image and volumes',
    output: { container: text(), written: bytes(), image: bytes(), volumes: bytes() },
    list: true,
    cache: '10m',
    run: space,
  },
  layers: {
    what: 'Layers of the image of an app with their size and command',
    on: onApp,
    output: { command: text(), size: bytes(), createdAt: time({ optional: true }) },
    list: true,
    cache: '1h',
    run: layers,
  },
  image: {
    what: 'Image of an app with its digest, size, architecture, age and source code',
    on: onApp,
    output: {
      image: text(),
      digest: text(),
      size: bytes(),
      architecture: text(),
      createdAt: time({ optional: true }),
      source: link({ optional: true }),
    },
    cache: '1h',
    run: imageFacts,
  },
  composeFile: {
    what: 'Text of the Compose files of an app, with secrets hidden',
    on: onApp,
    output: { path: text(), text: text() },
    list: true,
    run: composeFile,
  },
  processes: {
    what: 'Processes of an app that use the most processor time and memory',
    on: onApp,
    output: { command: text(), user: text(), cpu: count({ label: 'CPU' }), memory: bytes(), container: text() },
    list: true,
    cache: '10s',
    run: processes,
  },
} as const;
