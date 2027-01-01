import { Draft } from '../build.ts';
import { channelFromAddress } from '../channels.ts';
import { openTables } from '../read/sqlite.ts';
import { readJson, rowOf, wordOf, wordsOf } from '../read/text.ts';
import type { Tool } from '../types.ts';

export const beszel: Tool = {
  id: 'beszel',
  name: 'Beszel',
  logo: 'beszel',
  about: 'Alert channels. Connect Beszel to keep its machines',
  images: ['henrygd/beszel'],
  files: [{ name: 'data.db', what: 'Database', paths: ['/beszel_data/data.db'], beside: ['-wal'] }],
  read: ({ files }) =>
    openTables({ main: files['data.db'], wal: files['data.db-wal'] }, 'data.db', (tables) => {
      const draft = new Draft();
      for (const row of tables.rows('user_settings')) {
        const settings = rowOf(readJson(wordOf(row.settings), 'settings'));
        for (const address of wordsOf(settings.webhooks)) {
          const channel = channelFromAddress(address);
          if (channel) draft.connect(channel);
          else draft.skip(`Alerts through ${address.split(':')[0]}`);
        }
      }
      if (tables.rows('systems').length) draft.skip('Machines, they stay in Beszel');
      if (tables.rows('alerts').length) draft.skip('Limits per machine');
      return draft.done();
    }),
};
