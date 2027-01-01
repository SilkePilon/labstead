import type { Imported, ImportedCheck, ImportedConnection, ImportedLink, ImportedRule } from '@labstead/sdk';
import { sameAddress } from './read/address.ts';

const same = (one: ImportedLink, other: ImportedLink) =>
  one.container && other.container
    ? one.container === other.container && one.name === other.name
    : Boolean(one.address && other.address && sameAddress(one.address, other.address));

export class Draft {
  readonly links: ImportedLink[] = [];
  readonly connections: ImportedConnection[] = [];
  readonly checks: ImportedCheck[] = [];
  readonly rules: ImportedRule[] = [];
  readonly #pages = new Map<string, { icon?: string; items: string[] }>();
  readonly #skipped = new Set<string>();

  link(link: ImportedLink): ImportedLink {
    const known = this.links.find((one) => same(one, link));
    if (known) {
      for (const [key, value] of Object.entries(link)) Object.assign(known, { [key]: known[key as 'name'] || value });
      return known;
    }
    this.links.push(link);
    return link;
  }
  connect(connection: ImportedConnection): void {
    const mark = ({ plugin, fields }: ImportedConnection) => `${plugin} ${fields.address ?? JSON.stringify(fields)}`;
    const known = this.connections.find((one) => mark(one) === mark(connection));
    if (known) known.fields = { ...connection.fields, ...known.fields };
    else this.connections.push(connection);
  }
  check(check: ImportedCheck): void {
    if (!this.checks.some(({ target, type }) => target === check.target && type === check.type))
      this.checks.push(check);
  }
  place(page: string, item: string, icon?: string): void {
    const known = this.#pages.get(page) ?? { items: [] };
    if (icon) known.icon ??= icon;
    if (!known.items.includes(item)) known.items.push(item);
    this.#pages.set(page, known);
  }
  skip(what: string): void {
    this.#skipped.add(what);
  }
  done(): Imported {
    return {
      links: this.links,
      connections: this.connections,
      checks: this.checks,
      pages: [...this.#pages].map(([name, page]) => ({ name, ...page })),
      rules: this.rules,
      skipped: [...this.#skipped],
    };
  }
}

export const given = <T extends object>(value: T): { [K in keyof T]: Exclude<T[K], undefined> } =>
  Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) as never;
