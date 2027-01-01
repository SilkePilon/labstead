import { type Draft, type database, HostError } from '@labstead/sdk';
import type { Any } from '../_media/api.ts';

export { placeOf } from './place.ts';

type Database = Draft<typeof database>;
type Values = Partial<Database>;
export interface Client {
  close(): void;
}
interface Server<C extends Client> {
  engine: string;
  logo: string;
  open: (lab: Any) => Promise<C>;
  now: (client: C) => Promise<Values>;
  sizes?: (client: C) => Promise<Values>;
}

const ID = 'server';
const gone = new Set(['refused', 'connect', 'timeout', 'name']);

async function within<C extends Client, T>(lab: Any, { open }: Server<C>, work: (client: C) => Promise<T>): Promise<T> {
  const client = await open(lab);
  try {
    return await work(client);
  } finally {
    client.close();
  }
}

const baseOf = (lab: Any, { engine, logo }: Pick<Server<Client>, 'engine' | 'logo'>) => ({
  id: ID,
  name: lab.connection.name as string,
  logo,
  engine,
});

export const collector = <C extends Client>(server: Server<C>) => ({
  now: {
    every: '30s' as const,
    gives: ['database' as const],
    run: async (lab: Any): Promise<{ database: Database }> => {
      const base = baseOf(lab, server);
      try {
        return { database: { ...base, state: 'online', ...(await within(lab, server, server.now)) } };
      } catch (error) {
        if (!(error instanceof HostError && gone.has(error.code))) throw error;
        return { database: { ...base, state: 'offline', problem: error.message } };
      }
    },
  },
  ...(server.sizes && {
    sizes: {
      every: '15m' as const,
      gives: ['database' as const],
      details: true,
      run: async (lab: Any) => ({ database: { id: ID, ...(await within(lab, server, server.sizes!)) } as never }),
    },
  }),
});
