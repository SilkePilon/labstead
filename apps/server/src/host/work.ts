import { HostError, milliseconds } from '@labstead/sdk/runtime';
import type { Allowance } from './limits.ts';
import type { LinkState } from './link-state.ts';
import { readAddress } from './net/addresses.ts';
import { type Place, Places } from './net/places.ts';
import { Redactor } from './secrets/redactor.ts';
import { Vault } from './secrets/vault.ts';
import type { HostContext } from './types.ts';

export class Work {
  readonly state: LinkState;
  readonly context: HostContext;
  readonly allowance: Allowance;
  readonly signal: AbortSignal;
  readonly vault: Vault;
  #redactor: Redactor | undefined;

  constructor(state: LinkState, context: HostContext, allowance: Allowance, signal: AbortSignal) {
    this.state = state;
    this.context = context;
    this.allowance = allowance;
    this.signal = AbortSignal.any([signal, allowance.signal, state.signal]);
    this.vault = new Vault(context);
  }

  place(address: string, usualPort?: number): Place {
    const read = readAddress(this.vault.fill(address));
    const port = read?.port ?? usualPort;
    if (!read?.host || port === undefined) throw new HostError('input', 'The address needs a name and a port');
    const { link, reach, fields } = this.context;
    return new Places(link.address, reach, fields, link.typed).find(read.host, port);
  }

  get redactor(): Redactor {
    this.#redactor ??= new Redactor(this.#hidden());
    return this.#redactor;
  }

  hide(more: Record<string, string>): void {
    this.#redactor = new Redactor({ ...this.#hidden(), ...more });
  }

  within(time: string | undefined, usual: number): { signal: AbortSignal; clear(): void } {
    const late = new AbortController();
    const wait = time === undefined ? usual : milliseconds(time);
    const timer = setTimeout(() => late.abort(new HostError('timeout')), Math.min(wait, 2 ** 31 - 1));
    return { signal: AbortSignal.any([this.signal, late.signal]), clear: () => clearTimeout(timer) };
  }

  #hidden(): Record<string, string> {
    const { fields, secrets } = this.context;
    return Object.fromEntries(secrets.flatMap((name) => (fields[name] ? [[name, fields[name]]] : [])));
  }
}
