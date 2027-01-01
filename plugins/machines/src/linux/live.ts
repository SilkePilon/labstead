import { type Live, some, sum } from '../facts.ts';

type Files = Map<string, string[]>;

export function filesOf(lines: string[]): Files {
  const files: Files = new Map();
  for (const line of lines) {
    const at = line.startsWith('/proc/') ? line.indexOf(':') : line.startsWith('/') ? line.lastIndexOf(':') : -1;
    if (at < 0) continue;
    const path = line.slice(0, at);
    const values = files.get(path);
    if (values) values.push(line.slice(at + 1));
    else files.set(path, [line.slice(at + 1)]);
  }
  return files;
}
const numberIn = (files: Files, path: string) => {
  const text = files.get(path)?.[0];
  return text === undefined || text.trim() === '' ? undefined : Number(text);
};

function processors(lines: string[]) {
  return lines
    .filter((line) => line.startsWith('cpu'))
    .map((line) => {
      const times = line.trim().split(/\s+/).slice(1, 9).map(Number);
      const total = sum(times);
      return { busy: total - (times[3] ?? 0) - (times[4] ?? 0), total };
    });
}

function memory(files: Files) {
  const info = new Map<string, number>();
  for (const line of files.get('/proc/meminfo') ?? []) {
    const [, name, value] = /^(\w+):\s+(\d+)/.exec(line) ?? [];
    if (name) info.set(name, Number(value) * 1024);
  }
  const of = (name: string) => info.get(name) ?? 0;
  const swapSize = of('SwapTotal');
  const swap = { swapSize: swapSize || undefined, swapUsed: swapSize ? swapSize - of('SwapFree') : undefined };
  const limit = numberIn(files, '/sys/fs/cgroup/memory.max');
  const total = of('MemTotal');
  if (limit !== undefined && limit > 0 && limit < total * 0.99) {
    const idle = Number(
      /^inactive_file (\d+)/.exec(files.get('/sys/fs/cgroup/memory.stat')?.join('\n') ?? '')?.[1] ?? 0,
    );
    return {
      memorySize: limit,
      memoryUsed: Math.max(0, (numberIn(files, '/sys/fs/cgroup/memory.current') ?? 0) - idle),
    };
  }
  const cache = of('MemFree') + of('Buffers') + of('Cached') + of('SReclaimable') - of('Shmem');
  const arc = new Map(
    (files.get('/proc/spl/kstat/zfs/arcstats') ?? []).map((line) => [
      line.split(' ')[0],
      Number(line.trim().split(/\s+/)[2]),
    ]),
  );
  const shrinks = Math.max(0, (arc.get('size') ?? 0) - (arc.get('c_min') ?? 0));
  const free = (info.get('MemAvailable') ?? cache) + shrinks;
  return { memorySize: total || undefined, memoryUsed: total ? Math.max(0, total - free) : undefined, ...swap };
}

const pressureOf = (files: Files) => {
  const values = ['cpu', 'memory', 'io'].flatMap((name) => {
    const line = files.get(`/proc/pressure/${name}`)?.find((text) => text.startsWith('some'));
    return line ? Number(/avg60=([\d.]+)/.exec(line)?.[1]) : [];
  });
  return values.length > 0 ? Math.max(...values) : undefined;
};

export interface Sensors {
  names: Map<string, string>;
  belongs: Map<string, string>;
  domains: Map<string, string>;
  ranges: Map<string, number>;
}
export function readSensors(about: string[]): Sensors {
  const sensors: Sensors = { names: new Map(), belongs: new Map(), domains: new Map(), ranges: new Map() };
  for (const line of about) {
    const [, chip, name] = /^sensor \/sys\/class\/hwmon\/(hwmon\d+)\/name:(.*)$/.exec(line) ?? [];
    if (chip) sensors.names.set(chip, name!);
    const [, owner, place] = /^belongs (hwmon\d+) (.*)$/.exec(line) ?? [];
    if (owner) sensors.belongs.set(owner, place!);
    const [, domain, what, value] =
      /^\/sys\/class\/powercap\/(intel-rapl[:\d]+)\/(name|max_energy_range_uj):(.*)$/.exec(line) ?? [];
    if (domain && what === 'name') sensors.domains.set(domain, value!);
    else if (domain) sensors.ranges.set(domain, Number(value));
  }
  return sensors;
}

const chipIn = (path: string) => /\/(hwmon\d+)\//.exec(path)?.[1] ?? '';
const isHeat = (value: number) => value > 0 && value < 130;

function temperatureOf(files: Files, { names }: Sensors) {
  const values = [...files].flatMap(([path, [text]]) => {
    const zone = path.startsWith('/sys/class/thermal/');
    const chip = names.get(chipIn(path)) ?? '';
    const cpu = zone || (/\/temp\d+_input$/.test(path) && !['nvme', 'amdgpu', 'drivetemp'].includes(chip));
    return cpu ? Number(text) / 1000 : [];
  });
  const real = values.filter(isHeat);
  return real.length > 0 ? Math.max(...real) : undefined;
}

export function diskHeat(files: Files, sensors: Sensors): Map<string, number> {
  const heat = new Map<string, number>();
  for (const [path, [text]] of files) {
    const chip = chipIn(path);
    if (sensors.names.get(chip) !== 'nvme' || !path.endsWith('/temp1_input')) continue;
    const disk = /\/(nvme\d+)(?:\/|$)/.exec(sensors.belongs.get(chip) ?? '')?.[1];
    if (disk) heat.set(disk, Number(text) / 1000);
  }
  return heat;
}

function measuredPower(files: Files, sensors: Sensors, lines: string[]): number | undefined {
  for (const [path, [text]] of files) if (sensors.names.get(chipIn(path)) === 'power_meter') return Number(text) / 1e6;
  const currents = new Map<string, number>();
  let watts = 0;
  for (const line of lines) {
    const [, rail, unit, value] = /^\s*(\S+)_([AV]) (?:current|volt)\(\d+\)=([\d.]+)/.exec(line) ?? [];
    if (unit === 'A') currents.set(rail!, Number(value));
    else if (unit === 'V') watts += (currents.get(rail!) ?? 0) * Number(value);
  }
  return watts > 0 ? watts : undefined;
}

export function readLive(lines: string[], sensors: Sensors): Live {
  const files = filesOf(lines);
  const stat = files.get('/proc/stat') ?? [];
  const uptime = Number(files.get('/proc/uptime')?.[0]?.split(' ')[0]);
  const bootedAt = Number(stat.find((line) => line.startsWith('btime '))?.slice(6)) * 1000;
  const network: Live['counters']['network'] = {};
  const energy: Live['counters']['energy'] = {};
  const rested: Live['counters']['rested'] = {};
  const busy: number[] = [];
  for (const [path, [text]] of files) {
    const [, card, way] = /^\/sys\/class\/net\/(.+)\/statistics\/(rx|tx)_bytes$/.exec(path) ?? [];
    if (card) (network[card] ??= { received: 0, sent: 0 })[way === 'rx' ? 'received' : 'sent'] = Number(text);
    const domain = /^\/sys\/class\/powercap\/(.+)\/energy_uj$/.exec(path)?.[1];
    if (domain) energy[domain] = { value: Number(text), range: sensors.ranges.get(domain) ?? 0 };
    if (/residency_ms$/.test(path)) rested[path] = Number(text);
    if (path.endsWith('/gpu_busy_percent')) busy.push(Number(text));
  }
  return {
    counters: { at: uptime, cpu: processors(stat), network, energy: counted(energy, sensors.domains), rested },
    values: some({
      bootedAt,
      ...memory(files),
      load: Number(files.get('/proc/loadavg')?.[0]?.split(' ')[0]),
      pressure: pressureOf(files),
      temperature: temperatureOf(files, sensors),
      gpu: busy.length > 0 ? Math.max(...busy) : undefined,
      power: measuredPower(files, sensors, lines),
    }),
  };
}

function counted(energy: Live['counters']['energy'], domains: Map<string, string>) {
  const entries = Object.entries(energy);
  const whole = entries.filter(([domain]) => domains.get(domain) === 'psys');
  const parts = entries.filter(([domain]) => /^(package|dram)/.test(domains.get(domain) ?? ''));
  return Object.fromEntries(whole.length > 0 ? whole : parts);
}
