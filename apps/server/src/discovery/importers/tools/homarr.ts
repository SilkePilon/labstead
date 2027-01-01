import { createDecipheriv } from 'node:crypto';
import { Draft, given } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { isZip, unzip } from '../read/archive.ts';
import { logoOf } from '../read/icon.ts';
import { openTables, type Tables } from '../read/sqlite.ts';
import { numberOf, type Row, readJson, rowOf, textOf, wordOf } from '../read/text.ts';
import type { Inputs, Tool } from '../types.ts';

function opener(secret: string | undefined): (value: unknown) => string | undefined {
  const key = secret && /^[0-9a-f]{64}$/i.test(secret) ? Buffer.from(secret, 'hex') : undefined;
  return (value) => {
    const [data, iv] = (wordOf(value) ?? '').split('.');
    if (!key || !data || iv?.length !== 32) return undefined;
    try {
      const cipher = createDecipheriv('aes-256-cbc', key, Buffer.from(iv, 'hex'));
      return Buffer.concat([cipher.update(Buffer.from(data, 'hex')), cipher.final()]).toString('utf8');
    } catch {
      return undefined;
    }
  };
}

const optionsOf = (row: Row) => rowOf(rowOf(readJson(wordOf(row.options), 'options')).json);

function addConnections(draft: Draft, tables: Tables, open: ReturnType<typeof opener>): void {
  const secrets = new Map<unknown, Row>();
  let closed = false;
  for (const row of tables.rows('integrationSecret')) {
    const value = open(row.value);
    if (value === undefined) closed = true;
    secrets.set(row.integration_id, { ...secrets.get(row.integration_id), [String(row.kind)]: value });
  }
  for (const row of tables.rows('integration')) {
    const { username, realm, tokenId, apiKey, password, ...more } = rowOf(secrets.get(row.id));
    const user = realm && tokenId ? `${wordOf(username)}@${wordOf(realm)}!${wordOf(tokenId)}` : wordOf(username);
    draft.connect({
      plugin: String(row.kind).toLowerCase(),
      name: wordOf(row.name) ?? String(row.kind),
      fields: given({
        address: webAddress(row.url),
        username: user,
        key: wordOf(apiKey),
        password: wordOf(password),
        ...Object.fromEntries(Object.entries(more).map(([key, value]) => [key, wordOf(value)])),
      }) as Record<string, string>,
    });
  }
  if (closed) draft.skip('Keys, because the encryption key does not fit');
}

function addBoards(draft: Draft, tables: Tables): void {
  const apps = new Map(tables.rows('app').map((row) => [row.id, row]));
  const placed = new Set<unknown>();
  const named = new Map<unknown, string>();
  const integrations = new Map(tables.rows('integration').map((row) => [row.app_id, webAddress(row.url)]));
  const add = (row: Row, group?: string) => {
    const name = wordOf(row.name) ?? 'App';
    const inner = webAddress(row.ping_url) ?? integrations.get(row.id);
    const link = draft.link(
      given({
        name,
        address: webAddress(row.href) ?? inner ?? '',
        logo: logoOf(row.icon_url),
        about: wordOf(row.description),
        group,
        inner,
        container: wordOf(row.docker_container),
      }),
    );
    const target = webAddress(row.ping_url);
    if (target) draft.check({ name, target, type: 'http' });
    return link;
  };
  const sections = new Map(
    tables
      .rows('section')
      .map((row) => [
        row.id,
        { name: wordOf(row.name) ?? wordOf(optionsOf(row).title), y: numberOf(row.y_offset) ?? 0 },
      ]),
  );
  const widest = new Map<unknown, Row>();
  for (const row of tables.rows('layout'))
    if ((numberOf(row.column_count) ?? 0) > (numberOf(widest.get(row.board_id)?.column_count) ?? 0))
      widest.set(row.board_id, row);
  const nested = new Map(
    tables.rows('section_layout').map((row) => [`${row.section_id} ${row.layout_id}`, numberOf(row.y_offset) ?? 0]),
  );
  const spots = new Map(tables.rows('item_layout').map((row) => [`${row.item_id} ${row.layout_id}`, row]));
  for (const board of tables.rows('board'))
    named.set(board.id, wordOf(board.page_title) ?? wordOf(board.name) ?? 'Board');
  const found = tables.rows('item').flatMap((item) => {
    const app = item.kind === 'app' ? apps.get(optionsOf(item).appId) : undefined;
    const layout = widest.get(item.board_id)?.id;
    const spot = spots.get(`${item.id} ${layout}`);
    if (!app) return [];
    const section = sections.get(spot?.section_id);
    const row = nested.get(`${spot?.section_id} ${layout}`) ?? section?.y ?? 0;
    return [
      {
        app,
        board: item.board_id,
        group: section?.name,
        at: [row, numberOf(spot?.y_offset) ?? 0, numberOf(spot?.x_offset) ?? 0],
      },
    ];
  });
  found.sort((a, b) => a.at[0]! - b.at[0]! || a.at[1]! - b.at[1]! || a.at[2]! - b.at[2]!);
  for (const { app, board, group } of found) {
    placed.add(app.id);
    draft.place(named.get(board) ?? 'Board', add(app, group).name);
  }
  for (const app of apps.values()) if (!placed.has(app.id)) add(app);
}

function open({ files, variables }: Inputs): { main?: Uint8Array; wal?: Uint8Array; secret?: string } {
  const packed =
    files['backup.zip'] ?? (files['db.sqlite'] && isZip(files['db.sqlite']) ? files['db.sqlite'] : undefined);
  if (!packed)
    return { main: files['db.sqlite'], wal: files['db.sqlite-wal'], secret: variables.SECRET_ENCRYPTION_KEY };
  const inside = unzip(packed);
  const about = rowOf(readJson(textOf(inside['metadata.json']), 'metadata.json'));
  return { main: inside['db.sqlite'], secret: wordOf(about.encryptionKey) };
}

export const homarr: Tool = {
  id: 'homarr',
  name: 'Homarr',
  logo: 'homarr',
  about: 'Apps, keys, checks and boards',
  images: ['homarr-labs/homarr'],
  files: [{ name: 'db.sqlite', what: 'Database', paths: ['/appdata/db/db.sqlite'], beside: ['-wal'] }],
  upload: [{ name: 'backup.zip', what: 'Backup from Management, Tools', paths: [] }],
  read(inputs) {
    const { main, wal, secret } = open(inputs);
    return openTables({ main, wal }, 'db.sqlite', (tables) => {
      const draft = new Draft();
      addBoards(draft, tables);
      addConnections(draft, tables, opener(secret));
      for (const kind of new Set(tables.rows('item').map((row) => row.kind)))
        if (kind === 'notebook') draft.skip('Notes');
      if (tables.rows('board').some((board) => wordOf(board.custom_css))) draft.skip('Own styles');
      return draft.done();
    });
  },
};
