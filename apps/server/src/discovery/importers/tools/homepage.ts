import { Draft, given } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { logoOf } from '../read/icon.ts';
import { isRow, type Row, readYaml, rowOf, rowsOf, textOf, wordOf } from '../read/text.ts';
import type { Inputs, Tool } from '../types.ts';
import { addService } from './homepage-service.ts';

const folder = '/app/config';

function fill(text: string | undefined, { variables, files }: Inputs): string | undefined {
  return text?.replace(/\{\{(HOMEPAGE_(VAR|FILE)_\w+)\}\}/g, (all, name: string, way: string) => {
    const value = variables[name];
    if (value === undefined) return all;
    return way === 'VAR' ? value : (textOf(files[value]) ?? all);
  });
}

const firstOf = (row: Row): [string, unknown] | undefined => Object.entries(row)[0];

function readLayout(value: unknown): Map<string, { tab?: string }> {
  const rows = Array.isArray(value)
    ? value.filter(isRow).flatMap((row) => Object.entries(row))
    : Object.entries(rowOf(value));
  return new Map(rows.map(([name, one]) => [name, given({ tab: wordOf(rowOf(one).tab) })]));
}

function addGroup(draft: Draft, name: string, entries: unknown, page: string): void {
  for (const entry of rowsOf(entries)) {
    const [title, value] = firstOf(entry) ?? [];
    if (!title || !value) continue;
    if (Array.isArray(value)) addGroup(draft, title, value, page);
    else if (isRow(value)) addService(draft, title, value, name, page);
  }
}

export const homepage: Tool = {
  id: 'homepage',
  name: 'Homepage',
  logo: 'homepage',
  about: 'Apps, links, keys and pages',
  images: ['gethomepage/homepage', 'benphelps/homepage'],
  files: [
    { name: 'services.yaml', what: 'Services', paths: [`${folder}/services.yaml`, `${folder}/services.yml`] },
    { name: 'bookmarks.yaml', what: 'Bookmarks', paths: [`${folder}/bookmarks.yaml`], optional: true },
    { name: 'settings.yaml', what: 'Settings', paths: [`${folder}/settings.yaml`], optional: true },
    { name: 'docker.yaml', what: 'Docker hosts', paths: [`${folder}/docker.yaml`], optional: true },
  ],
  more: ({ variables }) =>
    Object.entries(variables).flatMap(([name, path]) => (name.startsWith('HOMEPAGE_FILE_') && path ? [path] : [])),
  read(inputs) {
    const draft = new Draft();
    const open = (name: string) => readYaml(fill(textOf(inputs.files[name]), inputs), name);
    const settings = rowOf(open('settings.yaml'));
    const layout = readLayout(settings.layout);
    const home = wordOf(settings.title) ?? 'Homepage';
    const firstTab = [...layout.values()].map(({ tab }) => tab).find(Boolean);
    const named = new Map(rowsOf(open('services.yaml')).flatMap((row) => Object.entries(row).slice(0, 1)));
    for (const name of new Set([...layout.keys(), ...named.keys()]))
      if (named.has(name)) addGroup(draft, name, named.get(name), layout.get(name)?.tab ?? firstTab ?? home);
    for (const group of rowsOf(open('bookmarks.yaml'))) {
      const [title = '', entries] = firstOf(group) ?? [];
      for (const entry of rowsOf(entries)) {
        const [name, list] = firstOf(entry) ?? [];
        const mark = rowOf(Array.isArray(list) ? list[0] : list);
        const address = webAddress(mark.href);
        if (name && address)
          draft.link(given({ name, address, logo: logoOf(mark.icon), group: title, about: wordOf(mark.description) }));
      }
    }
    for (const [name, host] of Object.entries(rowOf(open('docker.yaml')))) {
      const { host: machine, port, protocol } = rowOf(host);
      if (wordOf(machine))
        draft.connect({
          plugin: 'docker',
          name,
          fields: { address: `${protocol === 'https' ? 'https' : 'tcp'}://${wordOf(machine)}:${wordOf(port) ?? 2375}` },
        });
    }
    return draft.done();
  },
};
