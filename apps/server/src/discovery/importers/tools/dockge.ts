import { Draft } from '../build.ts';
import { webAddress } from '../read/address.ts';
import { openTables } from '../read/sqlite.ts';
import type { Tool } from '../types.ts';

export const dockge: Tool = {
  id: 'dockge',
  name: 'Dockge',
  logo: 'dockge',
  about: 'Other servers. The stacks are found without an import',
  images: ['louislam/dockge'],
  files: [{ name: 'dockge.db', what: 'Database', paths: ['/app/data/dockge.db'], beside: ['-wal'] }],
  read: ({ files }) =>
    openTables({ main: files['dockge.db'], wal: files['dockge.db-wal'] }, 'dockge.db', (tables) => {
      const draft = new Draft();
      for (const agent of tables.rows('agent')) {
        const address = webAddress(agent.url);
        if (address) draft.skip(`The server ${new URL(address).hostname}: add it as a connection`);
      }
      return draft.done();
    }),
};
