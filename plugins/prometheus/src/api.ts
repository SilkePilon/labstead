import { HttpError } from '@labstead/sdk';
import type { Any } from '../../_media/api.ts';

export type Labels = Record<string, string>;
export interface Sample {
  labels: Labels;
  value: number;
}
export interface Line {
  labels: Labels;
  points: [time: number, value: number][];
}
type Raw = [seconds: number, value: string];
interface Answer<T> {
  status: string;
  data?: { resultType: string; result: T };
}

const MOST_POINTS = 2000;
const finite = ([, text]: Raw) => {
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
};

export function reasonOf(error: unknown): string {
  if (!(error instanceof HttpError)) return error instanceof Error ? error.message : 'Unknown error';
  try {
    return (JSON.parse(error.text) as { error?: string }).error ?? error.message;
  } catch {
    return error.message;
  }
}

export async function ask(lab: Any, query: string): Promise<Sample[]> {
  const { data } = await lab.get<Answer<{ metric: Labels; value: Raw }[] | Raw>>('/api/v1/query', {
    query: { query },
    timeout: '15s',
  });
  if (data?.resultType === 'scalar') {
    const value = finite(data.result as Raw);
    return value === undefined ? [] : [{ labels: {}, value }];
  }
  if (data?.resultType !== 'vector') throw new Error('This query gives no current value');
  return (data.result as { metric: Labels; value: Raw }[]).flatMap(({ metric, value: raw }) => {
    const value = finite(raw);
    return value === undefined ? [] : [{ labels: metric, value }];
  });
}

interface Range {
  from: number;
  to: number;
  step: number;
}
export async function askRange(lab: Any, query: string, { from, to, step }: Range): Promise<Line[]> {
  const seconds = Math.max(1, Math.ceil(Math.max(step, (to - from) / MOST_POINTS) / 1000));
  const { data } = await lab.get<Answer<{ metric: Labels; values: Raw[] }[]>>('/api/v1/query_range', {
    query: { query, start: Math.floor(from / 1000), end: Math.floor(to / 1000), step: seconds },
    timeout: '30s',
  });
  return (data?.result ?? []).map(({ metric, values }) => ({
    labels: metric,
    points: values.flatMap((raw): [number, number][] => {
      const value = finite(raw);
      return value === undefined ? [] : [[raw[0] * 1000, value]];
    }),
  }));
}
