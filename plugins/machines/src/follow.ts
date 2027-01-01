import { type Item, type Lab, machine } from '@labstead/sdk';
import { type Platform, Reader } from './reader.ts';
import darwin from './script/darwin.sh';
import freebsd from './script/freebsd.sh';
import linux from './script/linux.sh';
import smartScript from './script/smart.sh';
import { readSmart, type Smart } from './smart.ts';

export interface Settings {
  every: string;
  smart: boolean;
  systemJobs: boolean;
}
type Reach = Lab<Record<string, never>, never, Settings>;

const scripts: Record<Platform, string> = { linux, freebsd, darwin };
const platforms: Record<string, Platform> = {
  Linux: 'linux',
  FreeBSD: 'freebsd',
  DragonFly: 'freebsd',
  Darwin: 'darwin',
};
const MINUTE = 60_000;
const SMART_EVERY = 6 * 60 * MINUTE;
const LONGEST_WAIT = 5 * MINUTE;
const STALE = 3 * MINUTE;

export const codeOf = (error: unknown) => (error as { code?: string } | undefined)?.code;
const isRefused = (error: unknown) => codeOf(error) === 'denied' || codeOf(error) === 'login';

interface KeptSmart {
  at: number;
  disks: Smart[];
}

export class Follower {
  readonly id: string;
  readonly stopping = new AbortController();
  reader: Reader | undefined;
  readAt = 0;
  tried = false;
  root = true;
  #round = 0;
  #asking = false;
  #onePerRun = false;

  constructor(id: string) {
    this.id = id;
  }

  get fresh(): boolean {
    return this.reader?.reading !== undefined && Date.now() - this.readAt < STALE;
  }

  async run(lab: Reach): Promise<void> {
    let wait = 15_000;
    while (!this.stopping.signal.aborted && !lab.signal.aborted) {
      const startedAt = Date.now();
      try {
        const platform = await this.#platform(lab);
        if (!platform) {
          this.tried = true;
          return;
        }
        if (this.reader?.platform !== platform) this.reader = new Reader(platform);
        if (this.#onePerRun) await this.#readOnce(lab, platform);
        else await this.#readOn(lab, platform);
      } catch (error) {
        if (this.stopping.signal.aborted || lab.signal.aborted) return;
        lab.log(`${this.id}: ${error instanceof Error ? error.message : error}`);
      }
      this.tried = true;
      wait = Date.now() - startedAt > 2 * MINUTE || this.#onePerRun ? 15_000 : Math.min(LONGEST_WAIT, wait * 2);
      await lab.sleep(this.#onePerRun ? MINUTE : wait);
    }
  }

  async #platform(lab: Reach): Promise<Platform | undefined> {
    const ask = (root: boolean) => lab.run(this.id, 'uname -s', { root, timeout: '30s', signal: this.stopping.signal });
    const { out } = await ask(this.root).catch((error: unknown) => {
      if (!this.root || !isRefused(error)) throw error;
      this.root = false;
      return ask(false);
    });
    return platforms[out.trim()];
  }

  #script(lab: Reach, platform: Platform, until: number | undefined): string {
    const every = Number.parseInt(lab.settings.every, 10) || 15;
    return `every=${every} from=${until === undefined ? 0 : this.#round} until=${until ?? ''}\n${scripts[platform]}`;
  }

  #took(lab: Reach, rounds: number): void {
    if (rounds === 0) return;
    const first = this.readAt === 0;
    this.readAt = Date.now();
    if (first) for (const collector of ['live', 'storage', 'jobs']) lab.refresh(collector);
  }

  async #readOn(lab: Reach, platform: Platform): Promise<void> {
    const patience = new AbortController();
    const stop = () => patience.abort();
    this.stopping.signal.addEventListener('abort', stop);
    let rounds = 0;
    const timer = setTimeout(() => {
      if (rounds > 0) return;
      this.#onePerRun = true;
      stop();
    }, MINUTE);
    try {
      const options = { input: this.#script(lab, platform, undefined), root: this.root, signal: patience.signal };
      for await (const chunk of lab.stream(this.id, 'sh', options)) {
        if (!('out' in chunk)) continue;
        const read = this.reader!.feed(chunk.out);
        rounds += read;
        this.#took(lab, read);
      }
    } finally {
      clearTimeout(timer);
      this.stopping.signal.removeEventListener('abort', stop);
    }
  }

  async #readOnce(lab: Reach, platform: Platform): Promise<void> {
    const input = this.#script(lab, platform, this.#round + 1);
    const { out } = await lab.run(this.id, 'sh', {
      input,
      root: this.root,
      timeout: '50s',
      signal: this.stopping.signal,
    });
    this.#took(lab, this.reader!.feed(out));
    this.#round = this.#round === 0 ? 4 : this.#round + 4;
  }

  async smart(lab: Reach): Promise<void> {
    if (this.#asking) return;
    this.#asking = true;
    try {
      await this.#readSmart(lab);
    } finally {
      this.#asking = false;
    }
  }

  async #readSmart(lab: Reach): Promise<void> {
    const { reader } = this;
    const about = reader?.reading?.about;
    if (!reader || !about || about.container || about.virtual || reader.platform === 'darwin') return;
    const key = `smart:${this.id}`;
    const kept = await lab.keep.get<KeptSmart>(key);
    if (kept) reader.smart = kept.disks;
    if (kept && Date.now() - kept.at < SMART_EVERY) return;
    const { out } = await lab.run(this.id, 'sh', { input: smartScript, root: this.root, timeout: '3m' });
    const { disks } = readSmart(out);
    const before = kept?.disks ?? [];
    reader.smart = disks.map((disk) =>
      disk.asleep ? { ...before.find((old) => old.disk === disk.disk), disk: disk.disk, asleep: true } : disk,
    );
    await lab.keep.set(key, { at: Date.now(), disks: reader.smart });
  }
}

export const followers = new Map<string, Follower>();

const canBeRead = (item: Item<typeof machine>) => item.state !== 'offline' && item.state !== 'stopped';

export async function followAll(lab: Reach): Promise<void> {
  while (!lab.signal.aborted) {
    const found = await lab.items(machine, { can: 'run' });
    const ids = new Set(found.map(({ id }) => id));
    for (const [id, follower] of followers) {
      if (ids.has(id)) continue;
      follower.stopping.abort();
      followers.delete(id);
    }
    for (const item of found) {
      if (followers.has(item.id) || !canBeRead(item)) continue;
      const follower = new Follower(item.id);
      followers.set(item.id, follower);
      void follower.run(lab).catch(() => followers.delete(item.id));
    }
    if (lab.settings.smart)
      for (const follower of followers.values())
        void follower
          .smart(lab)
          .catch((error: unknown) => lab.log(`${follower.id}: ${error instanceof Error ? error.message : error}`));
    await lab.sleep('10s');
  }
}

export async function settled(lab: Reach): Promise<Follower[] | undefined> {
  for (let tries = 0; tries < 20; tries++) {
    const list = [...followers.values()];
    if (list.length > 0 && list.every((one) => one.tried || one.reader?.reading)) break;
    await lab.sleep('1s');
  }
  const read = [...followers.values()].filter((one) => one.reader?.reading);
  return read.length > 0 ? read : undefined;
}
