import { conditionOf, placedParts } from './apps.ts';
import { diskLine, filesOn, listFolder } from './files.ts';
import { linesBetween } from './logs.ts';
import { bootOf, machineLoad, machineMemory } from './machines.ts';
import { clockText, DAY, HOUR, MINUTE } from './time.ts';
import { imageOf, versionOf } from './versions.ts';
import { GIB, type World } from './world.ts';

export interface Seat {
  machine: string;
  user: string;
  folder: string;
}
export interface Outcome {
  out?: string;
  err?: string;
  code?: number;
  folder?: string;
  clear?: boolean;
  leave?: boolean;
}
type Command = (world: World, seat: Seat, args: string[]) => Outcome;

const HOME = '/home/alex';
export const absolute = ({ folder }: Seat, path = HOME) => {
  const full = path.startsWith('~') ? HOME + path.slice(1) : path.startsWith('/') ? path : `${folder}/${path}`;
  const parts: string[] = [];
  for (const part of full.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '' && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
};
const table = (rows: string[][]) => {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows
    .map((row) =>
      row
        .map((cell, column) => cell.padEnd(widths[column]! + 2))
        .join('')
        .trimEnd(),
    )
    .join('\n');
};
const span = (milliseconds: number) =>
  milliseconds > 2 * DAY
    ? `${Math.floor(milliseconds / DAY)}d`
    : milliseconds > 2 * HOUR
      ? `${Math.floor(milliseconds / HOUR)}h`
      : `${Math.floor(milliseconds / MINUTE)}m`;

const containers: Command = (world, { machine }) => ({
  out: table([
    ['NAMES', 'IMAGE', 'STATUS', 'PORTS'],
    ...placedParts(world)
      .filter((one) => one.machine === machine)
      .filter(({ spec }) => conditionOf(world, spec).state !== 'stopped')
      .map(({ spec, one }) => [
        one.id,
        `${imageOf(one.image ?? spec.image)}:${one.version ?? versionOf(world, spec)}`,
        `Up ${span(world.time - conditionOf(world, spec).since)}`,
        one === spec.parts?.[0] || !spec.parts ? `${spec.port}/tcp` : '',
      ]),
  ]),
});
const pods: Command = (world, _seat, args) => {
  const everything = args.includes('-A');
  const space = args[args.indexOf('-n') + 1];
  const list = placedParts(world).filter(
    ({ spec }) => everything || spec.space === (args.includes('-n') ? space : 'default'),
  );
  if (list.length === 0) return { out: 'No resources found' };
  return {
    out: table([
      ['NAMESPACE', 'NAME', 'READY', 'STATUS', 'AGE', 'NODE'],
      ...list.map(({ id, spec, machine }) => {
        const { state, since } = conditionOf(world, spec);
        return [
          spec.space ?? 'default',
          id.slice(spec.id.length + 1),
          state === 'running' ? '1/1' : '0/1',
          state === 'running' ? 'Running' : state === 'starting' ? 'ContainerCreating' : 'Terminating',
          span(world.time - since),
          machine,
        ];
      }),
    ]),
  };
};
const nodes: Command = (world) => ({
  out: table([
    ['NAME', 'STATUS', 'ROLES', 'VERSION'],
    ...world.home.machines.map((spec) => [
      spec.id,
      bootOf(world, spec).state === 'online' ? 'Ready' : 'NotReady',
      spec.role === 'Worker' ? '<none>' : 'control-plane',
      world.home.platform.version,
    ]),
  ]),
});
const readLogs = (world: World, name: string | undefined): Outcome => {
  const found = world.apps.find(
    (spec) => spec.id === name || spec.parts?.some(({ id }) => id === name) || name?.startsWith(`${spec.id}-`),
  );
  if (!found) return { err: `There is no container ${name ?? ''}`, code: 1 };
  return {
    out: linesBetween(world, [found], world.time - DAY, world.time, { lines: 20 })
      .map(({ time, text }) => `${clockText(time!)} ${text}`)
      .join('\n'),
  };
};

const commands: Record<string, Command> = {
  help: () => ({ out: `This shell is part of the demo. It knows ${Object.keys(commands).sort().join(', ')}` }),
  ls: (world, seat, args) => {
    const path = absolute(seat, args.find((arg) => !arg.startsWith('-')) ?? '.');
    const files = filesOn(world, seat.machine);
    if (path in files) return { out: path };
    const names = listFolder(files, path);
    return names
      ? { out: names.join('  ') }
      : { err: `ls: cannot access '${path}': No such file or directory`, code: 2 };
  },
  cd: (world, seat, [path]) => {
    const folder = absolute(seat, path);
    return folder === '/' || listFolder(filesOn(world, seat.machine), folder)
      ? { folder }
      : { err: `cd: ${path}: No such file or directory`, code: 1 };
  },
  cat: (world, seat, args) => {
    const files = filesOn(world, seat.machine);
    const missing = args.find((arg) => !(absolute(seat, arg) in files));
    if (missing !== undefined) return { err: `cat: ${missing}: No such file or directory`, code: 1 };
    return {
      out: args
        .map((arg) => files[absolute(seat, arg)]!())
        .join('')
        .trimEnd(),
    };
  },
  pwd: (_world, { folder }) => ({ out: folder }),
  whoami: (_world, { user }) => ({ out: user }),
  id: (_world, { user }) => ({
    out: user === 'root' ? 'uid=0(root) gid=0(root)' : `uid=1000(${user}) gid=1000(${user})`,
  }),
  hostname: (_world, { machine }) => ({ out: machine }),
  echo: (_world, _seat, args) => ({ out: args.join(' ') }),
  true: () => ({}),
  date: (world) => ({ out: new Date(world.time).toUTCString() }),
  uname: (world, { machine }, args) => {
    const { kernel, arch } = world.machine(machine);
    const all = `Linux ${machine} ${kernel} ${arch === 'arm64' ? 'aarch64' : 'x86_64'} GNU/Linux`;
    if (args.includes('-a')) return { out: all };
    return { out: args.includes('-r') ? kernel : args.includes('-m') ? all.split(' ')[3]! : 'Linux' };
  },
  uptime: (world, { machine }) => {
    const spec = world.machine(machine);
    const load = machineLoad(world, spec, world.time);
    return {
      out: ` ${clockText(world.time)} up ${span(world.time - bootOf(world, spec).at)}, 1 user, load average: ${[1, 0.96, 0.93].map((part) => (load * part).toFixed(2)).join(', ')}`,
    };
  },
  free: (world, { machine }) => {
    const spec = world.machine(machine);
    const used = machineMemory(world, spec, world.time) / GIB;
    return {
      out: table([
        ['', 'total', 'used', 'free'],
        ['Mem:', `${spec.memory}Gi`, `${used.toFixed(1)}Gi`, `${(spec.memory - used).toFixed(1)}Gi`],
      ]),
    };
  },
  df: (world, { machine }) => {
    const { name, size, used, free, part } = diskLine(world, machine);
    return {
      out: table([
        ['Filesystem', 'Size', 'Used', 'Avail', 'Use%', 'Mounted on'],
        [name, `${size}G`, `${used}G`, `${free}G`, `${part}%`, '/'],
      ]),
    };
  },
  docker: (world, seat, [what, ...rest]) => {
    if (world.isCluster) return { err: 'docker: command not found', code: 127 };
    if (what === 'ps') return containers(world, seat, rest);
    if (what === 'logs')
      return readLogs(
        world,
        rest.find((arg) => !arg.startsWith('-')),
      );
    return { err: 'The demo knows docker ps and docker logs', code: 1 };
  },
  kubectl: (world, seat, [what, kind, ...rest]) => {
    if (!world.isCluster) return { err: 'kubectl: command not found', code: 127 };
    if (what === 'get' && /^(po|pods?)$/.test(kind ?? '')) return pods(world, seat, rest);
    if (what === 'get' && /^(no|nodes?)$/.test(kind ?? '')) return nodes(world, seat, rest);
    if (what === 'logs') return readLogs(world, kind);
    return { err: 'The demo knows kubectl get pods, get nodes and logs', code: 1 };
  },
  clear: () => ({ clear: true }),
  exit: () => ({ leave: true }),
};
const MOST_LENGTH = 2000;

function splitWords(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    ([, double, single, plain]) => double ?? single ?? plain ?? '',
  );
}
export function execute(world: World, seat: Seat, line: string): Outcome {
  let last: Outcome = {};
  let out = '';
  let here = seat;
  for (const [, part = '', sign] of line.slice(0, MOST_LENGTH).matchAll(/((?:"[^"]*"|'[^']*'|[^;&"'])+)(;|&&)?/g)) {
    const [name = '', ...args] = splitWords(part.trim().replace(/^sudo\s+/, ''));
    if (name === '') continue;
    const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
    last = command ? command(world, here, args) : { err: `${name}: command not found. Try help`, code: 127 };
    if (last.folder !== undefined) here = { ...here, folder: last.folder };
    if (last.out) out += `${out === '' ? '' : '\n'}${last.out}`;
    if (last.leave || ((last.code ?? 0) !== 0 && sign === '&&')) break;
  }
  return { ...last, out, folder: here.folder };
}
