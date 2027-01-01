import { type Draft, download } from '@labstead/sdk';
import { type Any, cap, qualityOf, type Row, spanOf, timeOf } from './api.ts';
import type { Product } from './product.ts';

const MOST = 200;
type Download = Draft<typeof download>;

const wordsOf = ({ errorMessage, statusMessages }: Row): string | undefined => {
  const lists: Row[] = statusMessages ?? [];
  const said = lists.flatMap(({ messages }) => messages ?? []).find(Boolean) ?? errorMessage ?? lists[0]?.title;
  if (!said) return undefined;
  if (/stalled with no connections/i.test(said)) return 'No seeders';
  return String(said)
    .replace(/ (for|in) \[.*$/, '')
    .replace(/\. [A-Z].*$/s, '')
    .replace(/\.$/, '')
    .slice(0, 160);
};
const low = (text: unknown) => String(text ?? '').toLowerCase();

export const stateOf = (row: Row): Pick<Download, 'state' | 'problem'> | undefined => {
  const status = low(row.status);
  const phase = low(row.trackedDownloadState);
  const troubled = low(row.trackedDownloadStatus);
  if (phase === 'imported' || phase === 'ignored') return undefined;
  if (/^(failed|downloadfailed|failedpending|downloadfailedpending)$/.test(phase) || status === 'failed')
    return { state: 'failed', problem: wordsOf(row) ?? 'Download failed' };
  if (phase === 'importblocked' || phase === 'importfailed')
    return { state: 'failed', problem: wordsOf(row) ?? 'Not imported' };
  if (phase === 'importpending' && troubled === 'warning')
    return { state: 'running', problem: wordsOf(row) ?? 'Not imported' };
  if (status === 'downloadclientunavailable') return { state: 'scheduled', problem: 'Download client unavailable' };
  if (status === 'warning' || troubled === 'error' || troubled === 'warning')
    return { state: 'running', problem: wordsOf(row) ?? 'Download stalled' };
  if (status === 'paused') return { state: 'stopped' };
  return { state: /^(queued|delay)$/.test(status) ? 'scheduled' : 'running' };
};

const waitsForImport = (row: Row) => /^(importpending|importblocked|importfailed)$/.test(low(row.trackedDownloadState));
const keyOf = (row: Row) => (row.downloadId ? String(row.downloadId).toLowerCase() : `queue-${row.id}`);

export async function readQueue(lab: Any, product: Product): Promise<Map<string, Row[]>> {
  const { holder, piece } = product;
  const { records } = await lab.get<{ records: Row[] }>(`${product.api}/queue`, {
    query: {
      page: 1,
      pageSize: MOST,
      [`include${holder.unknown}Items`]: true,
      [`include${cap(holder.key)}`]: true,
      [`include${cap(piece.key)}`]: true,
    },
  });
  const groups = new Map<string, Row[]>();
  for (const row of records) groups.set(keyOf(row), [...(groups.get(keyOf(row)) ?? []), row]);
  return groups;
}

export const partsOf = (product: Product, row: Row) => {
  const holder: Row | undefined = row[product.holder.key];
  return { holder, piece: (row[product.piece.key] ?? holder) as Row | undefined };
};

const noteOf = (product: Product, pieces: Row[], first: Row) =>
  product.type === 'movie' ? qualityOf(first.quality) : pieces.length > 1 ? product.piece.manyOf(pieces) : undefined;

function downloadOf(product: Product, id: string, rows: Row[]): Download | undefined {
  const [first] = rows as [Row, ...Row[]];
  const state = stateOf(first);
  if (!state) return undefined;
  const { holder, piece } = partsOf(product, first);
  const pieces = rows.flatMap((row) => partsOf(product, row).piece ?? []);
  const text: { name: string; note?: string } =
    holder && piece ? product.piece.textOf(piece, holder) : { name: String(first.title) };
  const size = Number(first.size) || 0;
  const left = Math.max(0, Number(first.sizeleft) || 0);
  const timeLeft = spanOf(first.timeleft);
  const running = state.state === 'running' && !state.problem && left > 0;
  return {
    id,
    ...text,
    ...(holder ? { note: noteOf(product, pieces, first) ?? text.note } : {}),
    ...state,
    type: product.type,
    progress: size > 0 ? Math.min(100, ((size - left) / size) * 100) : 0,
    size: size || undefined,
    timeLeft: running ? timeLeft : undefined,
    speed: running && timeLeft ? (left / timeLeft) * 1000 : undefined,
    addedAt: timeOf(first.added),
    cannot: [...(waitsForImport(first) ? [] : ['accept']), ...(holder ? [] : ['replace'])],
  };
}

export async function collectQueue(lab: Any, product: Product, link: (path: string) => string): Promise<Download[]> {
  const [groups, known] = await Promise.all([readQueue(lab, product), lab.items(download)]);
  const elsewhere = new Set(
    known
      .filter(({ from }) => !from.some(({ connection }) => connection === lab.connection.id))
      .flatMap(({ from }) => from.map(({ id }) => id.toLowerCase())),
  );
  return [...groups].flatMap(([id, rows]) => {
    const item = downloadOf(product, id, rows);
    if (!item || (!item.problem && elsewhere.has(id))) return [];
    return [{ ...item, link: link('/activity/queue') }];
  });
}

export async function rowsOf(lab: Any, product: Product, id: string): Promise<Row[]> {
  const rows = (await readQueue(lab, product)).get(id);
  if (!rows) throw new Error(`This download is no longer in the queue of ${product.name}`);
  return rows;
}

export const removeRows = (lab: Any, product: Product, rows: Row[], how: Record<string, boolean>) =>
  lab.delete(`${product.api}/queue/bulk`, { query: how, json: { ids: rows.map(({ id }) => id) } });
