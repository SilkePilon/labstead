import { type Disk, type Live, type Mount, type Storage, some } from './facts.ts';
import { sizesOf } from './linux/storage.ts';
import { linesOf, type Sections } from './rounds.ts';
import { readZfs } from './zfs.ts';

const valuesOf = (lines: string[]) =>
  new Map(
    lines.flatMap((line): [string, string][] => {
      const [, name, value] = /^([\w.]+)(?:: | = |: *\t)(.*)$/.exec(line) ?? [];
      return name ? [[name, value!]] : [];
    }),
  );

export function networkOf(lines: string[], isReal: (card: string) => boolean): Live['counters']['network'] {
  const network: Live['counters']['network'] = {};
  for (const line of lines) {
    if (!line.includes('<Link#')) continue;
    const words = line.trim().split(/\s+/);
    const card = words[0]!.replace(/\*$/, '');
    const numbers = words
      .slice(words.findIndex((word) => word.startsWith('<Link#')) + 1)
      .filter((word) => /^(\d+|-)$/.test(word));
    if (!isReal(card) || numbers.length < 7) continue;
    const counts =
      numbers.length > 8 || line.includes(' - ')
        ? { received: numbers.at(-6)!, sent: numbers.at(-2)! }
        : { received: numbers.at(-5)!, sent: numbers.at(-2)! };
    network[card] = { received: Number(counts.received), sent: Number(counts.sent) };
  }
  return network;
}

const notReal =
  /^(lo|tun|tap|bridge|epair|vlan|lagg|wg|pflog|pfsync|enc|gif|stf|utun|awdl|llw|ap|anpi|carp|ovpn|zt)\d*/;
const bootOf = (text: string | undefined) => Number(/sec = (\d+)/.exec(text ?? '')?.[1]) * 1000;
const loadOf = (text: string | undefined) => Number(/\{?\s*([\d.,]+)/.exec(text ?? '')?.[1]?.replace(',', '.'));

export function readFreebsdLive(lines: string[], storage: string[]): Live {
  const values = valuesOf(lines);
  const of = (name: string) => Number(values.get(name) ?? 0);
  const times = (values.get('kern.cp_times') ?? '').split(' ').map(Number);
  const cpu: Live['counters']['cpu'] = [];
  for (let at = 0; at + 4 < times.length; at += 5) {
    const total = times.slice(at, at + 5).reduce((a, b) => a + b, 0);
    cpu.push({ busy: total - times[at + 4]!, total });
  }
  const whole = cpu.reduce((a, b) => ({ busy: a.busy + b.busy, total: a.total + b.total }), { busy: 0, total: 0 });
  const pages = ['free', 'inactive', 'laundry', 'cache'].reduce(
    (all, name) => all + of(`vm.stats.vm.v_${name}_count`),
    0,
  );
  const arc = Math.max(0, of('kstat.zfs.misc.arcstats.size') - of('kstat.zfs.misc.arcstats.c_min'));
  const size = of('hw.physmem');
  const heat = [...values].flatMap(([name, value]) => (/temperature$/.test(name) ? Number.parseFloat(value) : []));
  const warm = heat.filter((value) => value > 0 && value < 130);
  const [, swapSize, swapUsed] =
    /^(?:\/|Total)\S*\s+(\d+)\s+(\d+)/.exec(
      storage.findLast((line) => /^(\/dev\/\S+|Total)\s+\d+\s+\d+\s+\d+\s+\d+%$/.test(line)) ?? '',
    ) ?? [];
  return {
    counters: {
      at: of('time') || secondsOf(lines),
      cpu: [whole, ...cpu],
      network: networkOf(lines, (card) => !notReal.test(card)),
      energy: {},
      rested: {},
    },
    values: some({
      bootedAt: bootOf(values.get('kern.boottime')),
      memorySize: size || undefined,
      memoryUsed: size ? Math.max(0, size - pages * of('hw.pagesize') - of('vfs.bufspace') - arc) : undefined,
      swapSize: swapSize ? Number(swapSize) * 1024 : undefined,
      swapUsed: swapUsed ? Number(swapUsed) * 1024 : undefined,
      load: loadOf(values.get('vm.loadavg')),
      temperature: warm.length > 0 ? Math.max(...warm) : undefined,
    }),
  };
}
const secondsOf = (lines: string[]) => Number(lines.find((line) => line.startsWith('time '))?.slice(5));

export function readFreebsdStorage(sections: Sections): Storage {
  const lines = linesOf(sections, 'mounts');
  const sizes = sizesOf(lines);
  const mounts = lines.flatMap((line): Mount[] => {
    const [, device, path, type] = /^mount (\S+)\s+(\S+)\s+(\S+)/.exec(line) ?? [];
    const size = path && sizes.get(path);
    return device && type && size && !/^\/boot/.test(path) ? [{ device, type, path, ...size, readOnly: false }] : [];
  });
  return { mounts, pools: readZfs(sections, (name) => name.replace(/p\d+(\.eli)?$/, '')) };
}

export function readGeom(lines: string[]): Disk[] {
  const disks: Disk[] = [];
  for (const line of lines) {
    const [, key, value = ''] = /^\s*(?:\d+\. )?([\w ]+): (.*)$/.exec(line) ?? [];
    const disk = disks.at(-1);
    if (key === 'Geom name') disks.push({ name: value, path: `/dev/${value}` });
    else if (disk && key === 'Mediasize') disk.size = Number(value.split(' ')[0]);
    else if (disk && key === 'descr') disk.model = value;
    else if (disk && key === 'ident' && value !== '(null)') disk.serial = value;
    else if (disk && key === 'rotationrate' && value !== 'unknown') disk.type = value === '0' ? 'ssd' : 'hdd';
  }
  return disks.filter(
    ({ name, model }) =>
      !/^cd/.test(name) && !/QEMU|VBOX|VMware|Virtual|VirtIO/i.test(model ?? '') && !/^vtbd/.test(name),
  );
}

export function readDarwinLive(lines: string[]): Live {
  const values = valuesOf(lines);
  const of = (name: string) => Number(values.get(name) ?? 0);
  const pages = (name: string) => Number(new RegExp(`^${name}:\\s+(\\d+)\\.`, 'm').exec(lines.join('\n'))?.[1] ?? 0);
  const idle = Number(
    lines
      .find((line) => line.startsWith('cpu '))
      ?.trim()
      .split(/\s+/)[3],
  );
  const swap = (name: string) =>
    Number.parseFloat(new RegExp(`${name} = ([\\d.]+)M`).exec(values.get('vm.swapusage') ?? '')?.[1] ?? '0') * 2 ** 20;
  const size = of('hw.memsize');
  const used =
    (pages('Pages wired down') + pages('Pages active') + pages('Pages occupied by compressor')) * of('hw.pagesize');
  return {
    counters: {
      at: secondsOf(lines),
      cpu: [],
      network: networkOf(lines, (card) => /^en\d/.test(card)),
      energy: {},
      rested: {},
    },
    values: some({
      bootedAt: bootOf(values.get('kern.boottime')),
      cpu: Number.isFinite(idle) ? 100 - idle : undefined,
      memorySize: size || undefined,
      memoryUsed: size ? Math.min(size, used) : undefined,
      swapSize: swap('total') || undefined,
      swapUsed: swap('total') ? swap('used') : undefined,
      load: loadOf(values.get('vm.loadavg')),
    }),
  };
}

export function readDarwinStorage(sections: Sections): Storage {
  const lines = linesOf(sections, 'mounts');
  const sizes = sizesOf(lines.map((line) => line.replace(/^(.*\s\d+%)\s+(\/.*)$/, '$1 $2')));
  const mounts = lines.flatMap((line): Mount[] => {
    const [, device, path, type] = /^mount (\/dev\/\S+) on (.+) \((\w+),/.exec(line) ?? [];
    if (!device || !path || !type || /^\/(private|System\/Volumes\/(?!Data$))/.test(path)) return [];
    const size = sizes.get(path);
    return size ? [{ device: device.replace(/s\d+(s\d+)?$/, ''), type, path, ...size, readOnly: false }] : [];
  });
  const data = mounts.find(({ path }) => path === '/System/Volumes/Data');
  return {
    mounts: data ? [{ ...data, path: '/' }, ...mounts.filter(({ device }) => device !== data.device)] : mounts,
    pools: [],
  };
}
