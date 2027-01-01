import { count, definePlugin, download, event, folder, issue, missing, release, stat, unused } from '@labstead/sdk';
import { pageAt } from './api.ts';
import { confirmImport } from './confirm.ts';
import { connectOf } from './connect.ts';
import { collectHealth, collectHistory } from './health.ts';
import { collectLibrary, removeUnplayed } from './library.ts';
import { acceptOffer, command, keepOffers, readOffers, searchFor } from './offers.ts';
import { findsOf, type Product } from './product.ts';
import { collectQueue, removeRows, rowsOf } from './queue.ts';
import { collectCalendar, collectWanted } from './wanted.ts';

export const defineArr = (product: Product) =>
  definePlugin({
    id: product.id,
    name: product.name,
    what: product.what,
    about: product.about,
    group: 'Media',
    popular: product.popular,
    logo: product.id,
    provides: { download, missing, release, folder, unused, stat, issue, event },
    finds: findsOf(product),
    connect: connectOf(product),
    settings: {
      unplayed: count({
        default: 12,
        min: 1,
        max: 120,
        unit: 'months',
        label: 'Unused after',
        what: 'Needs a connected media server that knows what was played',
      }),
    },
    collect: {
      queue: {
        every: '30s',
        gives: ['download'],
        run: async (lab) => ({ download: await collectQueue(lab, product, (path) => pageAt(lab, path)) }),
      },
      wanted: {
        every: '15m',
        gives: ['missing', 'stat'],
        run: async (lab) => {
          const found = await collectWanted(lab, product, await readOffers(lab), (path) => pageAt(lab, path));
          const ids = new Set(found.missing.map(({ id }) => id));
          await keepOffers(lab, (id) => ids.has(id));
          return found;
        },
      },
      calendar: {
        every: '30m',
        gives: ['release'],
        run: async (lab) => ({ release: await collectCalendar(lab, product, (path) => pageAt(lab, path)) }),
      },
      library: {
        every: '1h',
        gives: ['stat', 'folder', 'unused'],
        run: (lab) => collectLibrary(lab, product, pageAt(lab, '/')),
      },
      health: {
        every: '5m',
        gives: ['issue'],
        run: async (lab) => ({
          issue: await collectHealth(lab, product.api, product.name, (path) => pageAt(lab, path)),
        }),
      },
      history: {
        every: '5m',
        gives: ['event'],
        run: async (lab) => ({ event: await collectHistory(lab, product, (path) => pageAt(lab, path)) }),
      },
    },
    actions: {
      accept: {
        on: ['download', 'missing'],
        timeout: '4m',
        run: async (lab, { item }) => {
          if (item.kind === 'download') await confirmImport(lab, product, item.id);
          else await acceptOffer(lab, product, item.id);
          lab.refresh();
        },
      },
      replace: {
        on: 'download',
        run: async (lab, { item }) => {
          const rows = await rowsOf(lab, product, item.id);
          const ids = [...new Set(rows.map((row) => row[product.piece.id]).filter(Boolean))];
          await removeRows(lab, product, rows, { removeFromClient: true, blocklist: true, skipRedownload: true });
          if (ids.length) await command(lab, product, product.piece.search, { [product.piece.ids]: ids });
          lab.refresh('queue');
        },
      },
      remove: {
        on: ['download', 'unused'],
        timeout: '10m',
        run: async (lab, { item, input }) => {
          if (item.kind === 'unused') {
            await removeUnplayed(lab, product);
            lab.refresh('library');
            return;
          }
          const { files = false } = input as { files?: boolean };
          await removeRows(lab, product, await rowsOf(lab, product, item.id), {
            removeFromClient: files,
            blocklist: false,
          });
          lab.refresh('queue');
        },
      },
      block: {
        on: 'download',
        name: 'Block release',
        what: 'Removes it with its files and never downloads this release again.',
        icon: 'close',
        permission: 'requests',
        confirm: 'Block {name}?',
        busy: 'Blocking…',
        done: 'Blocked',
        run: async (lab, { item }) => {
          await removeRows(lab, product, await rowsOf(lab, product, item.id), {
            removeFromClient: true,
            blocklist: true,
            skipRedownload: true,
          });
          lab.refresh('queue');
        },
      },
      search: {
        on: 'missing',
        timeout: '5m',
        run: async (lab, { item }) => {
          await searchFor(lab, product, item.id);
          lab.refresh('wanted');
          lab.refresh('queue');
        },
      },
      skip: {
        on: ['missing', 'release'],
        run: async (lab, { item }) => {
          const { ids, monitor } = product.piece;
          await lab.put(`${product.api}${monitor}`, { [ids]: [Number(item.id)], monitored: false });
          lab.refresh(item.kind === 'missing' ? 'wanted' : 'calendar');
        },
      },
      searchAll: {
        name: 'Search missing',
        what: `Searches all missing ${product.piece.more}. This can take long.`,
        icon: 'search',
        permission: 'requests',
        busy: 'Starting…',
        done: 'Search started',
        run: async (lab) => {
          await command(lab, product, product.piece.searchAll);
        },
      },
    },
  });
