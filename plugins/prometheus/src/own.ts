import type { Draft, Item, issue, stat } from '@labstead/sdk';
import { type Any, pageAt } from '../../_media/api.ts';
import { ask, askRange, type Labels, reasonOf } from './api.ts';

interface Row {
  name: string;
  query: string;
  unit?: string;
}
const MOST_SERIES = 10;
const since = new Map<string, number>();

const rowsOf = (lab: Any) => (lab.settings.queries ?? []) as Row[];
const wordsOf = ({ __name__: _, ...labels }: Labels) => Object.values(labels).join(', ');
const idOf = ({ name }: Row, labels: Labels, isOne: boolean) =>
  `query/${name}${isOne ? '' : `/${JSON.stringify(Object.entries(labels).sort())}`}`;

export async function collectQueries(lab: Any): Promise<{ stat: Draft<typeof stat>[]; issue: Draft<typeof issue>[] }> {
  const rows = rowsOf(lab);
  const now = Date.now();
  const found = await Promise.all(
    rows.map(async (row, index) => {
      const link = pageAt(lab, `/graph?g0.expr=${encodeURIComponent(row.query)}`);
      try {
        const samples = (await ask(lab, row.query)).slice(0, MOST_SERIES);
        since.delete(row.name);
        return {
          stat: samples.map(({ labels, value }) => ({
            id: idOf(row, labels, samples.length === 1),
            name: samples.length === 1 ? row.name : `${row.name} ${wordsOf(labels)}`.trim(),
            value,
            unit: row.unit || undefined,
            order: index,
            link,
          })),
          issue: [],
        };
      } catch (error) {
        since.set(row.name, since.get(row.name) ?? now);
        return {
          stat: [],
          issue: [
            {
              id: `query/${row.name}`,
              name: `Query ${row.name} does not work`,
              why: reasonOf(error).slice(0, 300),
              level: 'look' as const,
              since: since.get(row.name)!,
              link,
            },
          ],
        };
      }
    }),
  );
  return { stat: found.flatMap((one) => one.stat), issue: found.flatMap((one) => one.issue) };
}

export async function queryHistory(
  lab: Any,
  { id }: Item,
  range: { from: number; to: number; step: number },
): Promise<[number, number][]> {
  for (const row of rowsOf(lab)) {
    if (id !== `query/${row.name}` && !id.startsWith(`query/${row.name}/`)) continue;
    const lines = await askRange(lab, row.query, range);
    const isOne = id === `query/${row.name}`;
    return lines.find(({ labels }) => idOf(row, labels, isOne) === id)?.points ?? [];
  }
  return [];
}
