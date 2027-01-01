import type { Json, Lab } from '@labstead/sdk';

export interface Mark<T = Json> {
  at: number;
  value: T;
}
type Marks = Record<string, Mark>;
const KEY = 'marks';

export class Store {
  #marks: Marks = {};
  version = 0;
  #loading: Promise<void> | undefined;

  load(lab: Pick<Lab, 'keep'>): Promise<void> {
    this.#loading ??= lab.keep.get<Marks>(KEY).then((marks) => {
      this.#marks = { ...marks, ...this.#marks };
      this.version++;
    });
    return this.#loading;
  }

  get<T = Json>(key: string): Mark<T> | undefined {
    return this.#marks[key] as Mark<T> | undefined;
  }

  has(key: string): boolean {
    return key in this.#marks;
  }

  list<T = Json>(prefix: string): [key: string, mark: Mark<T>][] {
    return Object.entries(this.#marks)
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, mark]) => [key.slice(prefix.length), mark as Mark<T>]);
  }

  async set(lab: Pick<Lab, 'keep'>, key: string, value: Json, at = Date.now()): Promise<void> {
    this.#marks[key] = { at, value };
    this.version++;
    await lab.keep.set(KEY, this.#marks);
  }

  async remove(lab: Pick<Lab, 'keep'>, ...keys: string[]): Promise<void> {
    for (const key of keys) delete this.#marks[key];
    this.version++;
    await lab.keep.set(KEY, this.#marks);
  }

  async clear(lab: Pick<Lab, 'keep'>): Promise<void> {
    this.#marks = {};
    this.version++;
    await lab.keep.delete(KEY);
  }
}
