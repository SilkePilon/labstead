import { HttpError } from '@labstead/sdk';
import { type Any, listOf, pageAt, type Row } from '../../_media/api.ts';

let machine: string | undefined;

export const read = async (lab: Any, path: string, query: Row = {}): Promise<Row> =>
  (await lab.get<Row>(path, { query })).MediaContainer ?? {};

export const identityOf = async (lab: Any) => {
  const identity = await read(lab, '/identity');
  machine = identity.machineIdentifier;
  return identity;
};

const serverOf = async (lab: Any): Promise<string> => machine ?? (await identityOf(lab)).machineIdentifier;

export const pagesOf = async (lab: Any) => {
  const server = await serverOf(lab);
  return {
    server,
    dashboard: pageAt(lab, `/web/index.html#!/settings/server/${server}/status/server-dashboard`),
    libraries: pageAt(lab, `/web/index.html#!/settings/server/${server}/manage/libraries`),
    item: (key: string) => pageAt(lab, `/web/index.html#!/server/${server}/details?key=${encodeURIComponent(key)}`),
  };
};

export const sectionsOf = async (lab: Any) => listOf<Row>((await read(lab, '/library/sections')).Directory);

const isUnknown = (error: unknown) => error instanceof HttpError && [404, 405].includes(error.status);

export const ask = (lab: Any, path: string, query: Row = {}) =>
  lab.post(path, undefined, { query }).catch((error: unknown) => {
    if (isUnknown(error)) return lab.get(path, { query });
    throw error;
  });
