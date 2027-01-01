import type { Draft, event, issue } from '@labstead/sdk';
import { type Any, cap, type Row, timeOf } from './api.ts';
import type { Product } from './product.ts';
import { partsOf } from './queue.ts';

const KEY = 'health';

const LONGEST = 48;
const short: [RegExp, string][] = [
  [/^RemotePathMapping/, 'Download folder not found'],
  [/^DownloadClientSorting/, 'Sorting is on in the download client'],
  [/^DownloadClientRootFolder/, 'Downloads go into the library folder'],
  [/^DownloadClientRemovesCompleted/, 'Download client removes finished downloads'],
  [/^DownloadClient/, 'Download client does not answer'],
  [/^ImportMechanism/, 'Import of finished downloads is off'],
  [/RootFolder/, 'Library folder missing'],
  [/^IndexerRss/, 'No indexer for new releases'],
  [/^IndexerSearch/, 'No indexer for searches'],
  [/^Indexer(LongTerm)?Status/, 'Indexers do not answer'],
  [/^ImportListStatus/, 'Import lists do not answer'],
  [/^Notification/, 'Notifications fail'],
  [/^Removed/, 'Removed from the online database'],
  [/^Mount/, 'Folder is read-only'],
  [/^SystemTime/, 'Clock is wrong'],
  [/^Proxy/, 'Proxy does not answer'],
  [/^RecyclingBin/, 'Recycle bin not writable'],
  [/^ApiKey/, 'API key is too short'],
];
const shortened = (text: string) => {
  const first = /^(.+?)[.;:]\s/s.exec(text)?.[1] ?? text.replace(/\.$/, '');
  return first.length > LONGEST ? `${first.slice(0, first.lastIndexOf(' ', LONGEST))}…` : first;
};
const wordsOf = (name: string, source: string, message: string) => ({
  name: `${name}: ${short.find(([check]) => check.test(source))?.[1] ?? shortened(message)}`,
  why: message.replace(/\.$/, ''),
});

export const issueId = async (lab: Any, source: string, message: string) =>
  `${source}-${(await lab.hash('sha1', message)).slice(0, 8)}`;

export async function sinceOf(lab: Any, ids: string[]): Promise<Record<string, number>> {
  const before = (await lab.keep.get<Record<string, number>>(KEY)) ?? {};
  const since = Object.fromEntries(ids.map((id) => [id, before[id] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(KEY, since);
  return since;
}

export async function collectHealth(
  lab: Any,
  api: Product['api'],
  name: string,
  link: (path: string) => string,
): Promise<Draft<typeof issue>[]> {
  const rows = (await lab.get<Row[]>(`${api}/health`)).filter(
    ({ source, type }) => source !== 'UpdateCheck' && /^(warning|error)$/i.test(type),
  );
  const ids = await Promise.all(rows.map(({ source, message }) => issueId(lab, source, String(message))));
  const since = await sinceOf(lab, ids);
  return rows.map(({ source, type, message }, index) => ({
    id: ids[index]!,
    ...wordsOf(name, String(source), String(message)),
    link: link('/system/status'),
    level: /^error$/i.test(type) && !/^Indexer/.test(source) ? 'bad' : 'look',
    since: since[ids[index]!]!,
  }));
}

const titleOf = ({ type }: Product, name: string, note: string | undefined) => {
  if (!note || type === 'movie') return name;
  return `${name}, ${type === 'series' ? `${note.charAt(0).toLowerCase()}${note.slice(1)}` : note}`;
};
const events: Record<string, Pick<Draft<typeof event>, 'level' | 'reason'>> = {
  downloadFolderImported: { level: 'info', reason: 'Added to the library' },
  downloadImported: { level: 'info', reason: 'Added to the library' },
  downloadFailed: { level: 'look', reason: 'Download failed' },
};
export async function collectHistory(
  lab: Any,
  product: Product,
  link: (path: string) => string,
): Promise<Draft<typeof event>[]> {
  const { records } = await lab.get<{ records: Row[] }>(`${product.api}/history`, {
    query: {
      page: 1,
      pageSize: 50,
      sortKey: 'date',
      sortDirection: 'descending',
      [`include${cap(product.holder.key)}`]: true,
      [`include${cap(product.piece.key)}`]: true,
    },
  });
  const groups = new Map<string, Row[]>();
  for (const row of records) {
    if (!events[row.eventType]) continue;
    const key = `${row.eventType}-${row.downloadId ?? row.id}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups].flatMap(([key, rows]) => {
    const [row] = rows as [Row, ...Row[]];
    const at = timeOf(row.date);
    if (!at) return [];
    const { holder, piece } = partsOf(product, row);
    const text = holder && piece ? product.piece.textOf(piece, holder) : { name: String(row.sourceTitle) };
    const note =
      rows.length > 1 ? product.piece.manyOf(rows.flatMap((one) => partsOf(product, one).piece ?? [])) : text.note;
    return {
      id: key,
      name: titleOf(product, text.name, note),
      link: link('/activity/history'),
      at,
      type: 'other' as const,
      ...events[row.eventType],
    };
  });
}
