import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { LinkState } from '../link-state.ts';
import { showPlace } from '../net/addresses.ts';
import { onlyInside } from '../net/inside.ts';
import type { SshLine } from '../ssh/line.ts';
import { Asker } from './ask.ts';

interface Container {
  Names?: string[];
  NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }> };
}
const FRESH_MS = 5000;
const PROHIBITED = 1;
const REFUSED = 2;

export class Engine {
  readonly #asker: Asker;
  #seen: { at: number; list: Promise<Container[]> } | undefined;

  constructor(state: LinkState) {
    this.#asker = new Asker(state);
  }

  get isAway(): boolean {
    return /^(ssh|tcp|https?):/.test(this.#address());
  }

  async locate(host: string): Promise<string | undefined> {
    const list = await this.#containers();
    const found = list.find(({ Names }) => Names?.some((name) => name.toLowerCase() === `/${host}`));
    return Object.values(found?.NetworkSettings?.Networks ?? {}).find(({ IPAddress }) => IPAddress)?.IPAddress;
  }

  async open(
    address: string,
    host: string,
    port: number,
    beside: LinkState | undefined,
    signal: AbortSignal,
  ): Promise<Duplex> {
    const line = this.#line() ?? beside?.ssh;
    if (!line) throw onlyInside('docker');
    try {
      return await line.tunnel(address, port, signal);
    } catch (error) {
      this.#seen = undefined;
      const { reason } = error as { reason?: number };
      if (reason === PROHIBITED) throw onlyInside('ssh');
      if (reason === REFUSED) throw new HostError('refused', `${showPlace(host, port)}: the connection is refused`);
      throw error;
    }
  }

  #line(): SshLine | undefined {
    return /^ssh:/.test(this.#address()) ? this.#asker.state.ssh : undefined;
  }

  #address(): string {
    return this.#asker.state.link.address?.trim() || process.env.DOCKER_HOST || '';
  }

  #containers(): Promise<Container[]> {
    if (!this.#seen || Date.now() - this.#seen.at > FRESH_MS) {
      const list = this.#asker
        .get<Container[]>('/containers/json', this.#asker.state.signal)
        .then((found) => found ?? []);
      list.catch(() => {
        this.#seen = undefined;
      });
      this.#seen = { at: Date.now(), list };
    }
    return this.#seen.list;
  }
}
