import { app, choice, definePlugin, flag, machine, update } from '@labstead/sdk';
import { type Scope, updatesOf } from './src/items.ts';
import { busyOn, checkOne, install, keepChecking, known, load } from './src/keeper.ts';

export default definePlugin({
  id: 'system',
  name: 'System updates',
  what: 'Packages and firmware of every machine',
  about:
    'Finds and installs updates of the operating system and firmware on every machine that can run a command. Works with apt, dnf, zypper, pacman, apk and many others.',
  group: 'Machines',
  standard: true,
  icon: 'update',
  sees: [app, machine],
  provides: { update },
  reach: [
    'deb.debian.org',
    'changelogs.ubuntu.com',
    'fedoraproject.org',
    'alpinelinux.org',
    'get.opensuse.org',
    'archlinux.org',
    'downloads.openwrt.org',
  ],
  settings: {
    scope: choice({ all: 'All updates', security: 'Security updates' }, { default: 'all', label: 'Packages' }),
    refresh: choice(
      { 3: '3 hours', 6: '6 hours', 12: '12 hours', 24: '24 hours' },
      { default: '6', label: 'Check every' },
    ),
    reboot: flag({
      default: false,
      label: 'Reboot after an update',
      what: 'Only when an update needs it. Waits until the machine and its apps are back',
    }),
  },
  watch: keepChecking,
  collect: {
    updates: {
      every: '5m',
      gives: ['update'],
      run: async (lab) => {
        const ids = (await lab.items(machine, { can: 'run' })).map(({ id }) => id);
        await load(lab, ids);
        const others = await lab.items(update);
        const covered = new Set(
          others
            .filter(
              ({ from, type }) =>
                type !== 'firmware' && type !== 'app' && !from.some(({ plugin }) => plugin === 'system'),
            )
            .flatMap((one) => [...(one.machines ?? []), ...(one.machine ? [one.machine] : [])]),
        );
        const scope = lab.settings.scope as Scope;
        return {
          update: ids.flatMap((id) => {
            const one = known.get(id);
            return one ? updatesOf(id, one, scope, busyOn(id), covered.has(id)) : [];
          }),
        };
      },
    },
  },
  updates: {
    on: ['update'],
    install: (lab, { update: item }) => install(lab, item as never, 'install'),
    undo: (lab, { update: item }) => install(lab, item as never, 'undo'),
  },
  actions: {
    check: {
      name: 'Check for updates',
      permission: 'jobs',
      icon: 'search',
      busy: 'Checking…',
      done: 'Checked',
      timeout: '15m',
      run: async (lab) => {
        const ids = (await lab.items(machine, { can: 'run' })).map(({ id }) => id);
        for (const [at, id] of ids.entries()) {
          lab.step(`Checking ${id}…`, at / ids.length);
          await checkOne(lab, id, true).catch((error: unknown) => {
            lab.note(`${id}: ${error instanceof Error ? error.message : error}`);
          });
        }
      },
    },
  },
});
