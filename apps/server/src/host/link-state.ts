import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import { dockerBase } from './docker/base.ts';
import { type AgentOptions, RoutedAgent } from './http/agent.ts';
import type { Base } from './http/base.ts';
import { CookieJar } from './http/cookies.ts';
import { SessionKeeper } from './http/session.ts';
import { webBase } from './http/web-base.ts';
import { kubernetesBase } from './kubernetes/base.ts';
import { Gate } from './limits.ts';
import { dial } from './net/dial.ts';
import type { Place } from './net/places.ts';
import { SshLine } from './ssh/line.ts';
import { readLogin } from './ssh/login.ts';
import type { Ways } from './through/index.ts';
import type { Link, Trust } from './types.ts';

export class LinkState {
  readonly link: Link;
  readonly trust: Trust;
  readonly cookies = new CookieJar();
  readonly session = new SessionKeeper(this.cookies);
  readonly gate = new Gate(8);
  readonly #closing = new AbortController();
  readonly kept: RoutedAgent;
  readonly fresh: RoutedAgent;
  readonly opening: AgentOptions;
  readonly #ways: Ways | undefined;
  app: string | undefined;
  #base: Promise<Base> | undefined;
  #ssh: SshLine | undefined;

  constructor(link: Link, trust: Trust, ways?: Ways) {
    this.link = link;
    this.app = link.app;
    this.#ways = ways;
    this.trust = trust;
    this.opening = {
      ...{ trust, link: link.id, anyCertificate: link.anyCertificate ?? false, signal: this.signal },
      dial: (place, signal) => this.dial(place, signal),
    };
    this.kept = new RoutedAgent(this.opening, true);
    this.fresh = new RoutedAgent(this.opening, false);
  }

  get signal(): AbortSignal {
    return this.#closing.signal;
  }

  get ssh(): SshLine {
    this.#ssh ??= new SshLine(readLogin(this.link), this.trust, this.link.id, (place, signal) => {
      const typed = this.link.typed === true || Boolean(this.link.fields.sshAddress);
      return this.dial({ ...place, typed }, signal);
    });
    return this.#ssh;
  }

  dial(place: Place, signal: AbortSignal): Promise<Duplex> {
    if (!this.#ways) return dial(place, signal);
    return this.#ways.dial(place, { id: this.link.id, via: this.link.via, app: this.app }, signal);
  }

  base(): Promise<Base> {
    this.#base ??= this.#findBase().catch((error) => {
      this.#base = undefined;
      throw error;
    });
    return this.#base;
  }

  close(): void {
    this.#closing.abort(new HostError('stopped', 'The connection was closed'));
    this.kept.destroy();
    this.fresh.destroy();
    this.#ssh?.close();
  }

  async #findBase(): Promise<Base> {
    if (this.link.via === 'docker') return dockerBase(this.link, () => this.ssh);
    if (this.link.via === 'kubernetes') return kubernetesBase(this.link);
    return webBase(this.link);
  }
}
