import { readImage } from './image.ts';
import { isStandalone, makerOf } from './services.ts';
import { isPublished, keyOf, type Unit } from './unit.ts';

export interface Group {
  id: string;
  space?: string;
  main: Unit;
  units: Unit[];
  custom: boolean;
}
interface Node {
  key: string;
  units: Unit[];
  first: Unit;
  published: boolean;
}

class Joined {
  readonly #parent = new Map<Node, Node>();

  root(node: Node): Node {
    const parent = this.#parent.get(node);
    return parent ? this.root(parent) : node;
  }
  join(one: Node, two: Node): void {
    const [a, b] = [this.root(one), this.root(two)];
    if (a !== b) this.#parent.set(b, a);
  }
}

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
const sharePrefix = (one: string, two: string) => {
  const [a, b] = [words(one), words(two)];
  return a[0] !== undefined && a[0] === b[0];
};
const escapeText = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const needs = (from: Node, to: Node) =>
  from.units.some(
    ({ place, through }) =>
      place.needs.some(({ service }) => service === to.key) || to.units.some((unit) => isThrough(through, unit)),
  );
const isThrough = (through: string | undefined, { seen, name }: Unit) =>
  through !== undefined && (seen.Id.startsWith(through) || through === name);

function mentions(from: Node, to: Node): boolean {
  const names = [...new Set([to.key, ...to.units.map(({ name }) => name)])].filter((name) => name.length > 1);
  const pattern = new RegExp(`(^|[@/,;=\\s])(${names.map(escapeText).join('|')})($|[:/,;\\s])`);
  return from.units.some(({ env }) =>
    Object.entries(env).some(
      ([name, value]) => value !== '' && !/^(PATH|HOSTNAME|HOME|USER)$/.test(name) && pattern.test(value),
    ),
  );
}
const isLinked = (from: Node, to: Node) => needs(from, to) || mentions(from, to);

function belongTogether(one: Node, two: Node, inProject: boolean): boolean {
  if (!inProject) return false;
  const [a, b] = [one.first, two.first];
  const related = needs(one, two) || needs(two, one) || sharePrefix(one.key, two.key);
  const quiet = !one.published || !two.published;
  if (readImage(a.image).repo === readImage(b.image).repo) return quiet;
  const maker = makerOf(a.image);
  if (maker !== undefined && maker === makerOf(b.image)) return quiet || related;
  if (a.service && b.service) return false;
  if (a.service || b.service) return quiet && related;
  return true;
}

const isHelper = ({ first }: Node) => first.helper !== undefined;

function attach(helpers: Node[], mains: Node[], joined: Joined, inProject: boolean): void {
  const waiting = new Set(helpers);
  const rootsOf = (nodes: Node[]) => [...new Set(nodes.map((node) => joined.root(node)))];
  for (let round = 0; round < 3 && waiting.size > 0; round++) {
    const placed = [...mains, ...helpers.filter((helper) => !waiting.has(helper))];
    for (const helper of [...waiting]) {
      const users = rootsOf(placed.filter((node) => isLinked(node, helper)));
      const used = rootsOf(placed.filter((node) => needs(helper, node)));
      const found = users.length > 0 ? users : used;
      if (found.length > 1) waiting.delete(helper);
      if (found.length !== 1) continue;
      joined.join(found[0]!, helper);
      waiting.delete(helper);
    }
  }
  const roots = rootsOf(mains);
  for (const helper of waiting) {
    if (isStandalone(helper.first.image)) continue;
    const named = roots.filter((root) =>
      mains.some((main) => joined.root(main) === root && sharePrefix(main.key, helper.key)),
    );
    const only =
      named.length === 1
        ? named[0]
        : inProject && roots.length === 1 && helper.first.helper?.role !== 'watcher'
          ? roots[0]
          : undefined;
    if (only) joined.join(only, helper);
  }
}

function weigh(node: Node, nodes: Node[], project: string | undefined): number {
  const { labels, service } = node.first;
  const shown = Object.keys(labels).some((name) =>
    /^(homepage\.|traefik\.http\.routers|caddy$|net\.unraid\.docker\.webui)/.test(name),
  );
  return (
    (isHelper(node) ? 0 : 20) +
    (service ? 6 : 0) +
    (node.published ? 4 : 0) +
    (shown ? 4 : 0) +
    (node.key === project ? 4 : 0) +
    (/^(app|web|server|frontend|main)$|[-_](app|web|server|frontend)$/.test(node.key) ? 3 : 0) +
    (/worker|cron|job|migrat|init|machine-learning|microservice/.test(node.key) ? -6 : 0) -
    nodes.filter((other) => other !== node && needs(other, node)).length
  );
}

function findMains(all: Node[]): Node[] {
  const mains = all.filter((node) => !isHelper(node));
  if (mains.length > 0 || all.length < 2) return mains;
  const alone = all.filter((node) => !all.some((other) => other !== node && isLinked(other, node)));
  const plain = alone.filter(({ first }) => first.helper?.role === 'job');
  return plain.length > 0 ? plain : alone;
}

function groupSpace(units: Unit[], project: string | undefined): Group[] {
  const nodes = new Map<string, Node>();
  for (const unit of units) {
    const key = keyOf(unit);
    const node = nodes.get(key) ?? { key, units: [], first: unit, published: false };
    node.units.push(unit);
    node.published ||= isPublished(unit);
    nodes.set(key, node);
  }
  const all = [...nodes.values()];
  const joined = new Joined();
  const mains = findMains(all);
  for (const [index, one] of mains.entries())
    for (const two of mains.slice(index + 1))
      if (belongTogether(one, two, project !== undefined)) joined.join(one, two);
  attach(
    all.filter((node) => !mains.includes(node)),
    mains,
    joined,
    project !== undefined,
  );
  const byRoot = new Map<Node, Node[]>();
  for (const node of all) byRoot.set(joined.root(node), [...(byRoot.get(joined.root(node)) ?? []), node]);
  return [...byRoot.values()].map((members) => {
    const ranked = members
      .map((node) => ({ node, weight: weigh(node, members, project) }))
      .sort((a, b) => b.weight - a.weight || a.node.key.localeCompare(b.node.key));
    const main = ranked[0]!.node;
    const own = members.filter((node) => !isHelper(node));
    return {
      id: project === undefined ? (main.first.place.service ?? main.first.id) : `${project}/${main.key}`,
      ...(project === undefined ? {} : { space: project }),
      main: main.first,
      units: [main, ...members.filter((node) => node !== main)].flatMap((node) => node.units),
      custom: own.length > 1 && own.every((node) => !node.first.service),
    };
  });
}

export function groupUnits(units: Unit[]): Group[] {
  const spaces = new Map<string | undefined, Unit[]>();
  for (const unit of units) spaces.set(unit.place.project, [...(spaces.get(unit.place.project) ?? []), unit]);
  return [...spaces].flatMap(([project, list]) => groupSpace(list, project));
}
