import type { Lab } from '@labstead/sdk';

type Level = 'warn' | 'error';
export interface Batch {
  text: string;
  level?: Level;
  until?: number;
}

const shapeOf = (line: string) => line.replace(/[\d.,]+/g, '#').replace(/[#=>\-\s*]+/g, ' ');

export class Output {
  readonly #words: (line: string) => string | undefined;
  readonly #send: (batch: Batch) => Promise<void>;
  #waiting: Batch[] = [];
  #counting: (Batch & { shape: string }) | undefined;

  constructor(words: ((line: string) => string | undefined) | undefined, send: (batch: Batch) => Promise<void>) {
    this.#words = words ?? ((line) => line);
    this.#send = send;
  }

  add(line: string, until: number, level?: Level): void {
    const text = level ? line : this.#words(line);
    if (!text?.trim()) return;
    const shape = /\d%/.test(text) ? shapeOf(text) : undefined;
    if (this.#counting && this.#counting.shape !== shape) this.#waiting.push(this.#counting);
    this.#counting = undefined;
    if (shape !== undefined) this.#counting = { text, until, shape };
    else this.#waiting.push({ text, until, ...(level && { level }) });
  }

  async flush(all = false): Promise<void> {
    if (all && this.#counting) {
      this.#waiting.push(this.#counting);
      this.#counting = undefined;
    }
    const list = this.#waiting;
    this.#waiting = [];
    for (let from = 0; from < list.length; ) {
      const { level } = list[from]!;
      let to = from;
      while (to < list.length && list[to]!.level === level) to++;
      const same = list.slice(from, to);
      const text = same.map((one) => one.text).join('\n');
      await this.#send({ text, until: same.at(-1)!.until!, ...(level && { level }) });
      from = to;
    }
  }
}

interface Printed {
  job: string;
  until: number;
}
const keyOf = (machine: string) => `printed:${machine}`;

export class Relay {
  readonly #lab: Pick<Lab, 'keep'>;
  readonly #machine: string;
  readonly #listeners = new Set<Pick<Lab, 'print'>>();
  #held: Batch[] = [];
  #printed: Printed | undefined;
  #job = '';

  constructor(lab: Pick<Lab, 'keep'>, machine: string) {
    this.#lab = lab;
    this.#machine = machine;
  }

  async follow(job: string): Promise<void> {
    this.#job = job;
    const printed = await this.#lab.keep.get<Printed>(keyOf(this.#machine));
    this.#printed = printed?.job === job ? printed : undefined;
  }

  async send(batch: Batch): Promise<void> {
    if (batch.until !== undefined && batch.until <= (this.#printed?.until ?? 0)) return;
    if (this.#listeners.size === 0) {
      this.#held.push(batch);
      return;
    }
    if (batch.until !== undefined) {
      this.#printed = { job: this.#job, until: batch.until };
      await this.#lab.keep.set(keyOf(this.#machine), this.#printed);
    }
    for (const one of this.#listeners) one.print(batch.text, batch.level);
  }

  async join(listener: Pick<Lab, 'print'>): Promise<void> {
    this.#listeners.add(listener);
    const held = this.#held;
    this.#held = [];
    for (const batch of held) await this.send(batch);
  }
  leave(listener: Pick<Lab, 'print'>): void {
    this.#listeners.delete(listener);
  }
  async end(): Promise<void> {
    await this.#lab.keep.delete(keyOf(this.#machine));
  }
}
