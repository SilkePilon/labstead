import { app as appKind, machine as machineKind, part as partKind, platform as platformKind } from '@labstead/sdk';
import type { Items } from '../core.ts';
import { parseChart } from './charts/ref.ts';
import { engineOf, titleOf } from './engines.ts';
import { type ImageRef, nameOf, parseRef, sourceOf } from './registry/ref.ts';
import type { App, Machine, Part, Platform, RunningImage, Wanted } from './types.ts';

const stem = (name: string) => name.split(/[-_]/)[0]!;
const related = (a: ImageRef, b: ImageRef) => {
  const [space, other] = [a, b].map(({ path }) => path.slice(0, path.lastIndexOf('/')));
  if (a.host !== b.host || a.tag !== b.tag || !space || space !== other || space === 'library') return false;
  const names = [stem(nameOf(a)), stem(nameOf(b))];
  return names[0] === names[1] || names.every((name) => stem(space.slice(space.lastIndexOf('/') + 1)) === name);
};

const imageOf = (part: Part): RunningImage | undefined => {
  const ref = part.image ? parseRef(part.image) : undefined;
  if (!ref) return undefined;
  const tag = ref.tag ?? part.version ?? (ref.digest ? undefined : 'latest');
  if (!tag) return undefined;
  const digest = part.digest?.replace(/^.*@/, '') || ref.digest;
  return { ref: { ...ref, tag }, source: sourceOf(ref), tag, parts: [part.id], ...(digest && { digest }) };
};

const gather = (parts: readonly Part[]) => {
  const images = new Map<string, RunningImage>();
  for (const part of parts) {
    const image = imageOf(part);
    if (!image) continue;
    const key = `${image.source}:${image.tag}`;
    const known = images.get(key);
    if (known) known.parts.push(part.id);
    else images.set(key, image);
  }
  const groups: RunningImage[][] = [];
  for (const image of images.values()) {
    const group = groups.find(([first]) => related(first!.ref, image.ref));
    if (group) group.push(image);
    else groups.push([image]);
  }
  return groups;
};

const near = (app: App, source: string) => {
  const word = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const name = word(nameOf(parseRef(source)!));
  return [app.id, app.name].map(word).some((own) => own.length > 2 && (own.includes(name) || name.includes(own)));
};
const mainOf = (app: App, groups: RunningImage[][]) => {
  const own = app.image && parseRef(app.image);
  return (
    (own && groups.find((group) => group.some(({ source }) => source === sourceOf(own)))) ||
    groups.find((group) => group.some(({ source }) => near(app, source))) ||
    groups.find((group) => !engineOf(group[0]!.ref)) ||
    groups[0]
  );
};

const printOf = (images: readonly RunningImage[]) =>
  images.map(({ source, tag, digest }) => `${source}:${tag}@${digest ?? ''}`).join(' ');

export const collect = (items: Items, self: (app: App, parts: Part[]) => boolean): Wanted[] => {
  const machines = new Map(items.all(machineKind).map((one): [string, Machine] => [one.id, one]));
  const platforms = new Map(items.all(platformKind).map((one): [string, Platform] => [one.id, one]));
  const byApp = Map.groupBy(items.all(partKind), (part) => part.app ?? '');
  const wanted: Wanted[] = [];

  for (const app of items.all(appKind)) {
    const parts = (byApp.get(app.id) ?? []).filter(({ state }) => state !== 'stopped' || app.state === 'stopped');
    const places = new Set(
      [...parts.map(({ machine }) => machine), ...(app.machines ?? [])].filter((id) => id !== undefined),
    );
    const platform = platforms.get(app.platform ?? '');
    const may = platform?.shared
      ? [...machines.values()]
          .filter((one) => one.platform === platform.id && one.takesApps !== false)
          .map(({ id }) => id)
      : [...places];
    const archs = [...new Set([...places].flatMap((id) => machines.get(id)?.arch ?? []))];
    const base = { app: app.id, archs, machines: [...new Set([...places, ...may])] };
    const target = {
      kind: self(app, parts) ? ('site' as const) : ('app' as const),
      id: app.id,
      name: app.name,
      ...(app.logo && { logo: app.logo }),
    };
    if (app.chart || app.origin === 'chart') {
      const name = app.chart ?? app.id;
      const version = app.chartVersion ?? '';
      const chart = app.chartSource ? parseChart(name, app.chartSource) : { address: '', name };
      wanted.push({
        ...base,
        id: app.id,
        target,
        type: 'chart',
        main: true,
        source: chart?.address.replace(/^https?:\/\//, '') ?? name,
        tag: version,
        images: [],
        ...(chart && { chart }),
        print: `chart ${chart?.address} ${name} ${version}`,
      });
      continue;
    }
    const groups = gather(parts);
    const main = mainOf(app, groups);
    const used = new Set<string>();
    for (const group of groups) {
      const [first] = group as [RunningImage];
      const name = nameOf(first.ref);
      let id = group === main ? app.id : `${app.id}.${name}`;
      if (used.has(id)) id = `${id}.${first.tag}`;
      used.add(id);
      wanted.push({
        ...base,
        id,
        target: group === main ? target : { ...target, kind: 'app', name: `${titleOf(first.ref)} for ${app.name}` },
        type: 'app',
        main: group === main,
        source: first.source,
        tag: first.tag,
        images: group,
        print: printOf(group),
      });
    }
  }
  return wanted;
};
