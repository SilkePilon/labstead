import { readAbout } from './about.ts';
import { readDarwinLive, readDarwinStorage, readFreebsdLive, readFreebsdStorage, readGeom } from './bsd.ts';
import { type About, type Counters, type Disk, type Live, type Plugged, type Storage, some, sum } from './facts.ts';
import { type Broken, type Job, readBroken, readJobs } from './jobs.ts';
import { readDisks, readPlugged } from './linux/disks.ts';
import { diskHeat, filesOf, readLive, readSensors, type Sensors } from './linux/live.ts';
import { readStorage } from './linux/storage.ts';
import { linesOf, Rounds, type Sections } from './rounds.ts';
import type { Smart } from './smart.ts';

export type Platform = 'linux' | 'freebsd' | 'darwin';

export interface Now {
  cpu?: number;
  perThread?: number[];
  download?: number;
  upload?: number;
  power?: number;
  gpu?: number;
  fan?: number;
}
export interface Reading {
  about: About;
  live: Live['values'] & Now;
  storage: Storage;
  disks: Disk[];
  plugged: Plugged[];
  heat: Map<string, number>;
  sections: Sections;
}

const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0);
const rounded = (value: number | undefined, digits = 1) =>
  value === undefined || Number.isNaN(value) ? undefined : Math.round(value * 10 ** digits) / 10 ** digits;

export function between(before: Counters | undefined, after: Counters): Now {
  if (!before) return {};
  const seconds = after.at - before.at;
  if (!(seconds > 0)) return {};
  const cpu = after.cpu.map(({ busy, total }, at) => {
    const old = before.cpu[at] ?? { busy: 0, total: 0 };
    return rounded(share(busy - old.busy, total - old.total))!;
  });
  const rate = (way: 'received' | 'sent') =>
    Math.round(
      sum(
        Object.entries(after.network).map(([card, values]) => {
          const old = before.network[card]?.[way];
          return old === undefined || values[way] < old ? 0 : values[way] - old;
        }),
      ) / seconds,
    );
  const joules = Object.entries(after.energy).map(([domain, { value, range }]) => {
    const old = before.energy[domain]?.value;
    if (old === undefined) return Number.NaN;
    return (value >= old ? value - old : value + range - old) / 1e6;
  });
  const awake = Object.entries(after.rested).flatMap(([path, value]) => {
    const old = before.rested[path];
    return old === undefined || value < old ? [] : 100 - share(value - old, seconds * 1000);
  });
  return some<Now>({
    cpu: cpu[0],
    perThread: cpu.length > 1 ? cpu.slice(1) : undefined,
    download: Object.keys(after.network).length > 0 ? rate('received') : undefined,
    upload: Object.keys(after.network).length > 0 ? rate('sent') : undefined,
    power: joules.length > 0 ? rounded(sum(joules) / seconds) : undefined,
    gpu: awake.length > 0 ? rounded(Math.max(...awake)) : undefined,
  });
}

const empty: Storage = { mounts: [], pools: [] };

export class Reader {
  readonly platform: Platform;
  smart: Smart[] = [];
  #rounds = new Rounds();
  #sensors: Sensors = readSensors([]);
  #before: Counters | undefined;
  #about: About | undefined;
  #storage: Storage = empty;
  #disks: Disk[] = [];
  #plugged: Plugged[] = [];
  #heat = new Map<string, number>();
  #calm: Now & { temperature?: number } = {};
  reading: Reading | undefined;

  constructor(platform: Platform) {
    this.platform = platform;
  }

  feed(text: string): number {
    let rounds = 0;
    for (const { sections, fresh } of this.#rounds.feed(text)) {
      this.#take(sections, fresh);
      rounds++;
    }
    return rounds;
  }

  jobs(all: boolean, now: number): Job[] {
    const { sections, about, live } = this.reading!;
    return readJobs(sections, { bootedAt: live.bootedAt, offset: about.offset, now, all });
  }
  broken(): Broken[] {
    return readBroken(this.reading!.sections);
  }

  #take(sections: Sections, fresh: Set<string>): void {
    if (fresh.has('about')) {
      const lines = linesOf(sections, 'about');
      this.#about = readAbout(lines);
      this.#sensors = readSensors(lines);
    }
    if (fresh.has('usb')) this.#plugged = readPlugged(linesOf(sections, 'usb'));
    if (fresh.has('disks')) {
      const lines = linesOf(sections, 'disks');
      this.#disks = this.platform === 'freebsd' ? readGeom(lines) : readDisks(lines);
    }
    if (fresh.has('mounts')) this.#storage = this.#readStorage(sections);
    if (fresh.has('calm')) this.#calmly(sections);
    if (!this.#about || !fresh.has('fast')) return;
    const fast = linesOf(sections, 'fast');
    const { counters, values } = this.#readLive(fast, sections);
    if (this.platform === 'linux')
      for (const [disk, heat] of diskHeat(filesOf(fast), this.#sensors)) this.#heat.set(disk, heat);
    const bootedAt = this.#steady(values.bootedAt);
    this.reading = {
      about: this.#about,
      live: {
        ...this.#calm,
        ...some({ ...between(this.#before, counters) }),
        ...values,
        ...(bootedAt ? { bootedAt } : {}),
      },
      storage: this.#storage,
      disks: this.#disks,
      plugged: this.#plugged,
      heat: this.#heat,
      sections,
    };
    this.#before = counters;
  }

  #steady(bootedAt: number | undefined): number | undefined {
    const before = this.reading?.live.bootedAt;
    return before !== undefined && bootedAt !== undefined && Math.abs(before - bootedAt) < 10_000 ? before : bootedAt;
  }

  #readLive(fast: string[], sections: Sections): Live {
    if (this.platform === 'freebsd') return readFreebsdLive(fast, linesOf(sections, 'mounts'));
    if (this.platform === 'darwin') return readDarwinLive(fast);
    const live = readLive(fast, this.#sensors);
    if (this.#about?.container) live.values.bootedAt = Date.now() - live.counters.at * 1000;
    return live;
  }

  #readStorage(sections: Sections): Storage {
    if (this.platform === 'freebsd') return readFreebsdStorage(sections);
    if (this.platform === 'darwin') return readDarwinStorage(sections);
    return readStorage(sections, this.#about?.system ?? '');
  }

  #calmly(sections: Sections): void {
    const fans: number[] = [];
    for (const line of linesOf(sections, 'calm')) {
      const speed = /\/fan\d+_input:(\d+)$/.exec(line)?.[1];
      if (speed) fans.push(Number(speed));
      const [, disk, heat] = /^drive (\S+) (\d+)$/.exec(line) ?? [];
      if (disk) this.#heat.set(disk, Number(heat) / 1000);
    }
    const cards = linesOf(sections, 'nvidia').map((line) => Number.parseFloat(line));
    const busy = cards.filter(Number.isFinite);
    this.#calm = some<Now>({
      fan: fans.length > 0 ? Math.max(...fans) : undefined,
      gpu: busy.length > 0 ? Math.max(...busy) : undefined,
    });
  }
}
