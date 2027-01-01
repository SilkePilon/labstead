import type { Change, Json, YamlEdit } from '@labstead/sdk';
import type { AnyLab } from '../engine/types.ts';
import { setDotenv } from './dotenv.ts';
import { soleName } from './interpolate.ts';
import type { Plain, Project, Source } from './project.ts';
import { definedIn, same } from './service.ts';

type Path = (string | number)[];
interface Wish {
  path: Path;
  root?: boolean;
  value: Json | undefined;
}

function put(target: any, [first, ...rest]: Path, value: Json | undefined): any {
  const copy = Array.isArray(target) ? [...target] : { ...(target ?? {}) };
  if (rest.length > 0) copy[first!] = put(copy[first!], rest, value);
  else if (value !== undefined) copy[first!] = value;
  else if (Array.isArray(copy)) copy.splice(Number(first), 1);
  else delete copy[first!];
  return copy;
}

const at = (target: any, path: Path) => path.reduce((value, key) => value?.[key], target);

const withoutEmpty = (value: any): any => {
  if (Array.isArray(value)) return value.map(withoutEmpty);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, one]) => [key, withoutEmpty(one)] as const)
      .filter(
        ([, one]) =>
          one !== undefined &&
          !(one && typeof one === 'object' && !Array.isArray(one) && Object.keys(one).length === 0),
      ),
  );
};

export class Edits {
  readonly #lab: AnyLab;
  readonly #project: Project;
  readonly #service: string;
  readonly #texts = new Map<string, string>();
  readonly #wishes = new Map<Source, Wish[]>();

  constructor(lab: AnyLab, project: Project, service: string) {
    this.#lab = lab;
    this.#project = project;
    this.#service = service;
  }

  home(key: string): { source: Source; body: Plain } {
    const all = definedIn(this.#project, this.#service);
    const withKey = all.findLast(({ value }) => value.services?.[this.#service]?.[key] !== undefined);
    const source = withKey ?? all.at(-1)!;
    return { source, body: source.value.services?.[this.#service] ?? {} };
  }

  wish(source: Source, path: Path, value: Json | undefined): void {
    this.#wishes.set(source, [...(this.#wishes.get(source) ?? []), { path, value }]);
  }

  drop(source: Source, path: Path): void {
    this.#wishes.set(source, [...(this.#wishes.get(source) ?? []), { path, root: true, value: undefined }]);
  }

  knows(name: string): string | undefined {
    return this.#project.envFiles.find(
      ({ shared, path, text }) =>
        shared && new RegExp(`^\\s*(export\\s+)?${name}\\s*[=:]`, 'm').test(this.#texts.get(path) ?? text),
    )?.path;
  }

  setVariable(path: string, name: string, value: string | undefined): void {
    const text = this.#texts.get(path) ?? this.#project.envFiles.find((file) => file.path === path)?.text ?? '';
    this.#texts.set(path, setDotenv(text, name, value));
  }

  sharedFile(): string | undefined {
    return this.#project.envFiles.find(({ shared }) => shared)?.path;
  }

  setScalar(key: string, path: Path, value: Json | undefined): void {
    const { source, body } = this.home(key);
    const name = soleName(at(body, path));
    const file = name && value !== undefined ? this.knows(name) : undefined;
    if (file) this.setVariable(file, name!, String(value));
    else this.wish(source, path, value);
  }

  async finish(): Promise<Change[]> {
    for (const [source, wishes] of this.#wishes) {
      const text = await this.#write(source, wishes);
      this.#texts.set(source.path, text);
    }
    const before = new Map([...this.#project.sources, ...this.#project.envFiles].map(({ path, text }) => [path, text]));
    return [...this.#texts]
      .map(([path, after]) => ({ path, before: before.get(path) ?? '', after }))
      .filter((change) => change.before !== change.after);
  }

  async #write(source: Source, wishes: Wish[]): Promise<string> {
    const full = ({ path, root }: Wish) => (root ? path : ['services', this.#service, ...path]);
    const wanted = withoutEmpty(wishes.reduce((value, wish) => put(value, full(wish), wish.value), source.value));
    const fits = async (text: string) => same(withoutEmpty(await this.#lab.yaml.parse(text)), wanted);
    const direct = wishes.map((wish) => edit(full(wish), wish.value));
    const places = [
      ...new Map(wishes.map((wish) => full(wish).slice(0, 3)).map((path) => [path.join(' '), path])).values(),
    ];
    const whole = places.map((path) => edit(path, at(wanted, path)));
    for (const edits of [direct, whole]) {
      const text = await this.#lab.yaml.edit(source.text, edits).catch(() => undefined);
      if (text !== undefined && (await fits(text))) return text;
    }
    throw new Error(`${source.path} is built in a way that cannot be changed automatically. Edit the file instead`);
  }
}

const edit = (path: Path, value: Json | undefined): YamlEdit =>
  value === undefined ? { path, remove: true } : { path, value };
