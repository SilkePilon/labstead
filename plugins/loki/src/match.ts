export type Labels = Record<string, string>;
export interface Shown {
  id: string;
  name: string;
  space?: string;
  parts: string[];
}
export interface Choice {
  label: string;
  values: string[];
  space?: [label: string, value: string];
}

const ofContainer = ['container_name', 'container', 'pod'];
const ofService = ['service_name', 'app', 'app_kubernetes_io_name', 'compose_service', 'job'];
const ofSpace = ['compose_project', 'namespace'];

const plain = (text: string) => text.replace(/^\//, '').toLowerCase();
const slug = (text: string) =>
  plain(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const spaceOf = (labels: Labels) => ofSpace.find((name) => labels[name]);

function choose(app: Shown, series: Labels[], labels: string[], wanted: Set<string>, read: (text: string) => string) {
  for (const label of labels) {
    const found = series.filter((one) => one[label] !== undefined && wanted.has(read(one[label])));
    const near = found.filter((one) => {
      const name = spaceOf(one);
      return name === undefined || app.space === undefined || one[name] === app.space;
    });
    if (near.length === 0) continue;
    const name = spaceOf(near[0]!);
    const isIn = name !== undefined && near.every((one) => one[name] === near[0]![name]);
    return {
      label,
      values: [...new Set(near.map((one) => one[label]!))].sort(),
      ...(isIn && { space: [name, near[0]![name]!] as [string, string] }),
    };
  }
  return undefined;
}

const keyOf = ({ label, values, space }: Choice) => JSON.stringify([label, values, space]);

export function matchApps(apps: Shown[], series: Labels[]): Map<string, Choice> {
  const choices = new Map<string, Choice>();
  for (const app of apps) {
    const choice =
      app.parts.length > 0
        ? choose(app, series, ofContainer, new Set(app.parts.map(plain)), plain)
        : choose(app, series, ofService, new Set([slug(app.name)]), slug);
    if (choice) choices.set(app.id, choice);
  }
  const uses = new Map<string, number>();
  for (const choice of choices.values()) uses.set(keyOf(choice), (uses.get(keyOf(choice)) ?? 0) + 1);
  return new Map([...choices].filter(([, choice]) => uses.get(keyOf(choice)) === 1));
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const quoted = (text: string) => JSON.stringify(text);

export function queryOf({ label, values, space }: Choice, search?: string): string {
  const parts = [
    `${label}=~${quoted(values.map(escaped).join('|'))}`,
    ...(space ? [`${space[0]}=${quoted(space[1])}`] : []),
  ];
  return `{${parts.join(',')}}${search ? ` |~ ${quoted(`(?i)${escaped(search)}`)}` : ''}`;
}
