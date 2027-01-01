import { Draft, given } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { isZip, unzip } from '../read/archive.ts';
import { logoOf } from '../read/icon.ts';
import { openTables } from '../read/sqlite.ts';
import { isRow, numberOf, type Row, readJson, rowOf, rowsOf, textOf, wordOf, wordsOf } from '../read/text.ts';
import { type Inputs, type Tool, Unreadable } from '../types.ts';

interface Entry {
  row: Row;
  groups: string[];
  order: number;
}

function fromTables({ files }: Inputs): Entry[] {
  return openTables({ main: files['app.sqlite'], wal: files['app.sqlite-wal'] }, 'app.sqlite', (tables) => {
    const rows = tables.rows('items').filter((row) => !row.deleted_at);
    const tags = new Map(rows.filter((row) => numberOf(row.type) === 1).map((row) => [row.id, wordOf(row.title)]));
    const links = tables.rows('item_tag');
    return rows
      .filter((row) => numberOf(row.type) !== 1)
      .map((row) => ({
        row,
        groups: links
          .filter((link) => link.item_id === row.id)
          .map((link) => tags.get(link.tag_id))
          .filter((name) => name !== undefined && name !== 'app.dashboard') as string[],
        order: numberOf(row.order) ?? 0,
      }));
  });
}

function fromExport(data: Uint8Array): Entry[] {
  const text = textOf(isZip(data) ? unzip(data)['HeimdallExport.json'] : data);
  const list = readJson(text, 'HeimdallExport.json');
  if (!Array.isArray(list)) throw new Unreadable('This is not an export of Heimdall');
  return rowsOf(list).map((row) => ({ row, groups: wordsOf(row.tags), order: numberOf(row.pinned_order) ?? 0 }));
}

const productOf = ({ class: type, title }: Row) => wordOf(type)?.split('\\').at(-1) ?? wordOf(title);

export const heimdall: Tool = {
  id: 'heimdall',
  name: 'Heimdall',
  logo: 'heimdall',
  about: 'Apps, links and keys',
  images: ['linuxserver/heimdall'],
  files: [{ name: 'app.sqlite', what: 'Database', paths: ['/config/www/app.sqlite'], beside: ['-wal'] }],
  upload: [{ name: 'export.zip', what: 'Export from Settings', paths: [] }],
  read(inputs) {
    const draft = new Draft();
    const packed = inputs.files['export.zip'];
    const entries = packed ? fromExport(packed) : fromTables(inputs);
    for (const { row, groups } of entries.sort((a, b) => a.order - b.order)) {
      const address = webAddress(row.url);
      const name = wordOf(row.title);
      if (!address || !name) continue;
      const config = wordOf(row.description)?.startsWith('{') ? rowOf(readJson(wordOf(row.description), name)) : {};
      const inner = webAddress(config.override_url);
      const about = wordOf(row.appdescription);
      draft.link(given({ name, address, logo: logoOf(row.icon), group: groups[0], about, inner }));
      for (const group of groups.length ? groups : ['Heimdall']) draft.place(group, name);
      const product = productOf(row);
      const key = wordOf(config.apikey) ?? wordOf(config.api_key);
      const password = wordOf(config.password);
      if (isRow(config) && product && (key || password))
        draft.connect({
          plugin: product.toLowerCase(),
          name,
          fields: given({ address: inner ?? address, key, username: wordOf(config.username), password }) as Record<
            string,
            string
          >,
        });
    }
    return draft.done();
  },
};
