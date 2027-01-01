import { Draft } from '../build.ts';
import { isZip, untar } from '../read/archive.ts';
import { numberOf, readJson, rowOf, rowsOf, textOf, wordOf } from '../read/text.ts';
import { type Inputs, type Tool, Unreadable } from '../types.ts';

const own = /^(unix|npipe):/;

function exported({ files }: Inputs): string | undefined {
  const data = files['backup.tar.gz'];
  if (!data) return textOf(files['export.json']);
  if (isZip(data)) throw new Unreadable('This is not a backup of Portainer');
  if (data[0] !== 0x1f) throw new Unreadable('This backup has a password. Make one without a password');
  const inside = untar(data);
  const name = Object.keys(inside).find((file) => /^export-\d+\.json$/.test(file));
  if (!name) throw new Unreadable('This backup has no export inside. Use Portainer 2.20 or newer');
  return textOf(inside[name]);
}

export const portainer: Tool = {
  id: 'portainer',
  name: 'Portainer',
  logo: 'portainer',
  about: 'Docker hosts and update rules. The stacks are found without an import',
  images: ['portainer/portainer-ce', 'portainer/portainer-ee'],
  files: [],
  upload: [{ name: 'backup.tar.gz', what: 'Backup from Settings, without a password', paths: [] }],
  read(inputs) {
    const draft = new Draft();
    const all = rowOf(readJson(exported(inputs), 'The export'));
    if (!Array.isArray(all.endpoints)) throw new Unreadable('This is not a backup of Portainer');
    for (const endpoint of rowsOf(all.endpoints)) {
      const name = wordOf(endpoint.Name) ?? 'Docker';
      const address = wordOf(endpoint.URL) ?? '';
      if (own.test(address) || !address) continue;
      const secured = rowOf(endpoint.TLSConfig).TLS === true;
      if (numberOf(endpoint.Type) === 1 && !secured) draft.connect({ plugin: 'docker', name, fields: { address } });
      else draft.skip(`The environment ${name}: add it as a connection`);
    }
    for (const stack of rowsOf(all.stacks))
      if (stack.AutoUpdate) draft.skip(`Updates from git of ${wordOf(stack.Name)}: turn them off there first`);
    if (rowsOf(all.registries).length) draft.skip('Passwords of registries');
    if (rowsOf(all.users).length > 1) draft.skip('Users and teams');
    return draft.done();
  },
};
