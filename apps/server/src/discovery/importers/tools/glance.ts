import { Draft, given } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { logoOf } from '../read/icon.ts';
import { type Row, readYaml, rowOf, rowsOf, secondsOf, textOf, wordOf } from '../read/text.ts';
import type { Inputs, Tool } from '../types.ts';

const folder = '/app/config';
const include = /^([ \t]*)(?:-[ \t]*)?(?:!|\$)include:[ \t]*(.+)$/gm;
const MOST_DEPTH = 10;
const pathOf = (file: string) => {
  const name = file.trim().replace(/^["']|["']$/g, '');
  return name.startsWith('/') ? name : `${folder}/${name.replace(/^\.\//, '')}`;
};
const fileAt = (files: Inputs['files'], path: string) => textOf(files[path] ?? files[path.split('/').at(-1)!]);

function joined(text: string, files: Inputs['files'], missing: Set<string>, depth = 0): string {
  return text.replace(include, (_all, indent: string, file: string) => {
    const part = depth < MOST_DEPTH ? fileAt(files, pathOf(file)) : undefined;
    if (part === undefined) {
      missing.add(pathOf(file));
      return '';
    }
    return joined(part, files, missing, depth + 1)
      .split('\n')
      .map((line) => indent + line)
      .join('\n');
  });
}

const filled = (text: string, { variables, files }: Inputs) =>
  text.replace(
    /(\\?)\$\{(?:(secret|readFileFromEnv):)?([\w-]+)\}/g,
    (all, escaped: string, way: string | undefined, name: string) => {
      if (escaped) return all.slice(1);
      const value =
        way === 'secret'
          ? textOf(files[`/run/secrets/${name}`])
          : way
            ? textOf(files[variables[name] ?? ''])
            : variables[name];
      return (value ?? '').trim();
    },
  );

function* widgetsIn(list: unknown): Generator<Row> {
  for (const widget of rowsOf(list)) {
    yield widget;
    yield* widgetsIn(widget.widgets);
  }
}

const quiet = new Set(['group', 'split-column', 'clock', 'calendar', 'search', 'html']);
const services: Record<string, string> = {
  'pihole-v6': 'pihole',
  pihole: 'pihole',
  adguard: 'adguard-home',
  technitium: 'technitium',
};

function addWidget(draft: Draft, widget: Row, page: string): void {
  const type = wordOf(widget.type) ?? '';
  if (type === 'monitor') {
    for (const site of rowsOf(widget.sites)) {
      const address = webAddress(site.url);
      const name = wordOf(site.title);
      if (!address || !name) continue;
      const inner = webAddress(site['check-url']);
      const link = draft.link(given({ name, address, logo: logoOf(site.icon), group: wordOf(widget.title), inner }));
      draft.place(page, link.name);
      const codes = Array.isArray(site['alt-status-codes']) ? site['alt-status-codes'].map(String) : [];
      draft.check(
        given({
          name,
          target: inner ?? address,
          type: 'http' as const,
          every: secondsOf(widget.cache),
          statuses: codes.length ? ['200', ...codes] : undefined,
        }),
      );
    }
  } else if (type === 'bookmarks') {
    for (const group of rowsOf(widget.groups))
      for (const mark of rowsOf(group.links)) {
        const address = webAddress(mark.url);
        if (address)
          draft.link(
            given({
              name: wordOf(mark.title) ?? address,
              address,
              logo: logoOf(mark.icon),
              group: wordOf(group.title),
            }),
          );
      }
  } else if (type === 'docker-containers') {
    for (const [container, value] of Object.entries(rowOf(widget.containers))) {
      const { name, url, icon, description } = rowOf(value);
      const link = draft.link(
        given({
          name: wordOf(name) ?? container,
          address: webAddress(url) ?? '',
          logo: logoOf(icon),
          about: wordOf(description),
          container,
        }),
      );
      draft.place(page, link.name);
    }
  } else if (type === 'dns-stats') {
    const address = webAddress(widget.url);
    const plugin = services[wordOf(widget.service) ?? ''];
    if (address && plugin)
      draft.connect({
        plugin,
        fields: given({
          address,
          key: wordOf(widget.token),
          username: wordOf(widget.username),
          password: wordOf(widget.password),
        }) as Record<string, string>,
      });
  } else if (!quiet.has(type)) draft.skip(`Widget ${type}`);
}

export const glance: Tool = {
  id: 'glance',
  name: 'Glance',
  logo: 'glance',
  about: 'Apps, links, checks and pages',
  images: ['glanceapp/glance'],
  files: [{ name: 'glance.yml', what: 'Configuration', paths: [`${folder}/glance.yml`, '/app/glance.yml'] }],
  more(inputs) {
    const missing = new Set<string>();
    const text = joined(textOf(inputs.files['glance.yml']) ?? '', inputs.files, missing);
    const secrets = [...text.matchAll(/\$\{(secret|readFileFromEnv):([\w-]+)\}/g)].flatMap(([, way, name]) =>
      way === 'secret' ? [`/run/secrets/${name}`] : (inputs.variables[name!] ?? []),
    );
    return [...missing, ...secrets];
  },
  read(inputs) {
    const draft = new Draft();
    const missing = new Set<string>();
    const text = filled(joined(textOf(inputs.files['glance.yml']) ?? '', inputs.files, missing), inputs);
    for (const path of missing) draft.skip(`${path.split('/').at(-1)}, because the file is missing`);
    for (const page of rowsOf(rowOf(readYaml(text, 'glance.yml')).pages)) {
      const name = wordOf(page.name) ?? 'Glance';
      const lists = [page['head-widgets'], ...rowsOf(page.columns).map(({ widgets }) => widgets)];
      for (const list of lists) for (const widget of widgetsIn(list)) addWidget(draft, widget, name);
    }
    return draft.done();
  },
};
