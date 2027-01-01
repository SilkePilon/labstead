import { Draft, given } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { logoOf } from '../read/icon.ts';
import { numberOf, type Row, readYaml, rowOf, rowsOf, textOf, wordOf } from '../read/text.ts';
import type { Tool } from '../types.ts';

const folder = '/app/user-data';
const products: [RegExp, string][] = [
  [/^gl-/, 'glances'],
  [/^pi-hole/, 'pihole'],
  [/^adguard/, 'adguard-home'],
  [/^proxmox/, 'proxmox'],
  [/^(nextcloud|uptime-kuma|linkding|gluetun|sabnzbd)/, '$1'],
];

const pagesIn = (config: Row) =>
  rowsOf(config.pages).flatMap(({ name, path }) => {
    const file = wordOf(path);
    return file && !/^https?:/.test(file) ? [{ name: wordOf(name) ?? file, file: file.replace(/^\/+/, '') }] : [];
  });

function addItem(draft: Draft, item: Row, group: string, page: string, all: Row): void {
  const children = rowsOf(item.subItems);
  for (const child of children) addItem(draft, child, group, page, all);
  const address = webAddress(item.url);
  const name = wordOf(item.title);
  if (!address || !name) return;
  const inner = webAddress(item.localUrl);
  const link = draft.link(
    given({ name, address, logo: logoOf(item.icon), group, about: wordOf(item.description), inner }),
  );
  draft.place(page, link.name);
  const wanted = item.statusCheck ?? all.statusCheck;
  const every = numberOf(item.statusCheckInterval) ?? numberOf(all.statusCheckInterval);
  if (wanted === true) {
    const codes = wordOf(item.statusCheckAcceptCodes);
    draft.check(
      given({
        name,
        target: webAddress(item.statusCheckUrl) ?? address,
        type: 'http' as const,
        every: every || undefined,
        statuses: codes ? ['200-299', ...codes.split(/[\s,]+/)] : undefined,
      }),
    );
  }
  if (item.pingCheckEnabled === true && wordOf(item.pingCheckHost))
    draft.check(
      given({
        name,
        target: wordOf(item.pingCheckHost)!,
        type: 'ping' as const,
        every: numberOf(item.pingCheckInterval),
      }),
    );
}

export const dashy: Tool = {
  id: 'dashy',
  name: 'Dashy',
  logo: 'dashy',
  about: 'Apps, links, checks and pages',
  images: ['lissy93/dashy'],
  files: [{ name: 'conf.yml', what: 'Configuration', paths: [`${folder}/conf.yml`, '/app/public/conf.yml'] }],
  more: ({ files }) =>
    pagesIn(rowOf(readYaml(textOf(files['conf.yml']), 'conf.yml'))).map(({ file }) => `${folder}/${file}`),
  read({ files, variables }) {
    const draft = new Draft();
    const main = rowOf(readYaml(textOf(files['conf.yml']), 'conf.yml'));
    const all = rowOf(main.appConfig);
    const add = (config: Row, page: string) => {
      for (const section of rowsOf(config.sections)) {
        const group = wordOf(section.name) ?? page;
        for (const item of rowsOf(section.items)) addItem(draft, item, group, page, all);
        for (const widget of rowsOf(section.widgets)) {
          const type = wordOf(widget.type) ?? '';
          const options = rowOf(widget.options);
          const value = (field: string) => {
            const word = wordOf(options[field]);
            return word && variables[word] ? variables[word] : word;
          };
          const [pattern, product] = products.find(([one]) => one.test(type)) ?? [];
          const address = webAddress(value('hostname') ?? value('host') ?? value('url'));
          if (pattern && product && address)
            draft.connect({
              plugin: type.match(pattern)![0].replace(pattern, product),
              fields: given({
                address,
                key: value('apiKey'),
                username: value('username'),
                password: value('password'),
              }) as Record<string, string>,
            });
          else if (type) draft.skip(`Widget ${type}`);
        }
      }
    };
    add(main, wordOf(rowOf(main.pageInfo).title) ?? 'Dashy');
    for (const { name, file } of pagesIn(main)) {
      const data = files[`${folder}/${file}`] ?? files[file];
      if (data) add(rowOf(readYaml(textOf(data), file)), name);
      else draft.skip(`Page ${name}, because ${file} is missing`);
    }
    if (rowsOf(rowOf(all.auth).users).length) draft.skip('Accounts');
    return draft.done();
  },
};
