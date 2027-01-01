import { HostError, HttpError, type LabOf } from '@labstead/sdk';

export const fields = {
  address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:61208' },
  user: { type: 'text', label: 'User', optional: true, default: 'glances' },
  password: { type: 'secret', label: 'Password', optional: true },
} as const;
export type GlancesLab = LabOf<typeof fields, Record<never, never>>;

const VERSIONS = [5, 4, 3];
let base: string | undefined;

const isMissing = (error: unknown) => error instanceof HttpError && error.status === 404;

export async function findVersion(lab: GlancesLab): Promise<string> {
  for (const number of VERSIONS) {
    const path = `/api/${number}`;
    try {
      const answer = await lab.get<string | { version: string }>(`${path}/version`);
      const version = typeof answer === 'string' ? answer : answer.version;
      if (!/^\d+\./.test(version ?? '')) throw new HostError('answer', 'This is not Glances');
      base = path;
      return version;
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
  throw new HostError('answer', 'No Glances API answers there. Version 3.4 or newer is needed, started with -w or -s');
}

export async function read<T>(lab: GlancesLab, part: string): Promise<T | undefined> {
  if (!base) await findVersion(lab);
  try {
    return await lab.get<T>(`${base}/${part}`);
  } catch (error) {
    if (!isMissing(error)) throw error;
    return undefined;
  }
}

export async function readList<T>(lab: GlancesLab, part: string): Promise<T[]> {
  const answer = await read<T[] | { data?: T[] }>(lab, part);
  return Array.isArray(answer) ? answer : (answer?.data ?? []);
}
