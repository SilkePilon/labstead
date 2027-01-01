import type { Any, Row } from '../../_media/api.ts';

interface Answer {
  result?: {
    labels?: string[];
    data?: [time: number, ...values: ([value: number | null, rate: number, flags: number] | null)[]][];
  };
}
export interface Cell {
  at: number;
  names: string[];
  value: number;
}

const EMPTY = 1;

export async function query(lab: Any, asked: Row): Promise<Cell[]> {
  const { result } = await lab.get<Answer>('/api/v2/data', {
    query: { format: 'json2', options: 'minify|unaligned', ...asked },
    timeout: '15s',
  });
  const names = (result?.labels ?? []).slice(1).map((label) => label.split(','));
  return (result?.data ?? []).flatMap(([at, ...values]) =>
    values.flatMap((cell, index) => {
      if (!cell || typeof cell[0] !== 'number' || (cell[2] & EMPTY) !== 0) return [];
      return [{ at: at * 1000, names: names[index] ?? [], value: cell[0] }];
    }),
  );
}
