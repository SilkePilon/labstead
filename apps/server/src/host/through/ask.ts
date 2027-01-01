import { RawJson } from '@labstead/sandbox';
import { HttpError } from '@labstead/sdk/runtime';
import { fetchJson } from '../http/index.ts';
import { Allowance } from '../limits.ts';
import type { LinkState } from '../link-state.ts';
import type { Callbacks } from '../types.ts';
import { Work } from '../work.ts';

const ASK_TIMEOUT = '10s';

export class Asker {
  readonly state: LinkState;
  readonly #allowance = new Allowance();

  constructor(state: LinkState) {
    this.state = state;
  }

  work(signal: AbortSignal): Work {
    const { link } = this.state;
    const context = { link, fields: {}, secrets: [], reach: [], callbacks: {} as Callbacks };
    return new Work(this.state, context, this.#allowance, signal);
  }

  async get<T>(path: string, signal: AbortSignal): Promise<T | undefined> {
    try {
      const answer = await fetchJson(this.work(signal), path, { timeout: ASK_TIMEOUT });
      return (answer instanceof RawJson ? JSON.parse(answer.text) : answer) as T;
    } catch (error) {
      if (error instanceof HttpError && error.status === 404) return undefined;
      throw error;
    }
  }
}
