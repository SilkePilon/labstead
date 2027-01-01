import type {
  Connection,
  Discovery,
  ImportPreview,
  OtherUpdater,
  Platform,
  PluginEntry,
  PluginState,
} from '@labstead/protocol';
import { firstFound, inGit, linkOf, nearby, offers, platformsOf, stateOf } from './plugins.ts';

type Entry = { id: string } & Record<string, unknown>;
interface Needs {
  catalog: PluginEntry[];
  lab: string;
  fresh: boolean;
  list: (topic: string) => Map<string, Entry>;
  put: (topic: string, entries: Entry[], gone?: string[]) => void;
  tell: (topic: string) => void;
  refuse: (status: number, message: string, fields?: Record<string, string>) => Error;
  finish: (pages: string[] | null) => void;
  appear: () => void;
  measure: () => void;
}
const GOOD = 'good-key';
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function createSetup({ catalog, lab, fresh, list, put, tell, refuse, finish, appear, measure }: Needs) {
  const missing = lab === 'missing';
  const discovery: Discovery = {
    busy: false,
    at: fresh ? null : Date.now(),
    network: { state: 'never', done: null },
    main: null,
    platforms: platformsOf(missing),
    found: fresh ? [] : [...firstFound().map((one) => (one.plugin === 'jellyfin' ? { ...one, fresh: true } : one))],
    imports: [],
  };
  const change = (next: Partial<Discovery>) => {
    Object.assign(discovery, next);
    tell('discovery');
  };
  const platform = (id: string, next: Partial<Platform>) =>
    change({ platforms: discovery.platforms.map((one) => (one.id === id ? { ...one, ...next } : one)) });
  const entryOf = (id: string) => {
    const found = catalog.find((one) => one.id === id);
    if (!found) throw refuse(404, `There is no plugin ${id}`);
    return found;
  };
  const stateNow = (id: string) => list('plugins').get(id) as unknown as PluginState;
  const save = (id: string, next: Partial<PluginState>) =>
    put('plugins', [{ ...stateNow(id), ...next } as unknown as Entry]);
  const link = (connection: Connection) => {
    put('connections', [connection as unknown as Entry]);
    save(connection.plugin, { on: true });
    change({
      found: discovery.found.map((one) =>
        one.plugin === connection.plugin ? { ...one, state: 'connected', fresh: false } : one,
      ),
    });
    return connection;
  };

  let scanned = false;
  let sockets = !missing;
  async function scan() {
    change({ busy: true });
    for (const { id, state } of discovery.platforms) {
      if (state === 'found') continue;
      platform(id, { state: 'checking' });
      await pause(180);
      if (id === 'docker' && sockets) {
        platform(id, {
          state: 'found',
          missing: undefined,
          connection: 'docker-1',
          version: '29.6.2',
          numbers: [
            { label: 'machines', value: 2 },
            { label: 'containers', value: 26 },
            { label: 'memory', value: 48 * 1024 ** 3, unit: 'bytes' },
          ],
          parts: [
            { role: 'Reverse proxy', name: 'Caddy', logo: 'caddy', version: '2.11.4' },
            { role: 'Smart home', name: 'Home Assistant', logo: 'home-assistant', version: '2026.12.4' },
            { role: 'Media', name: 'Jellyfin', logo: 'jellyfin', version: '12.3' },
            { role: 'Operating system', name: 'Debian', logo: 'debian', version: '13' },
          ],
        });
        change({ main: 'docker' });
      } else if (id === 'proxmox' && lab === 'two') {
        platform(id, {
          state: 'found',
          missing: undefined,
          version: '9.3.1',
          numbers: [
            { label: 'machines', value: 2 },
            { label: 'guests', value: 9 },
            { label: 'memory', value: 64 * 1024 ** 3, unit: 'bytes' },
          ],
        });
      } else platform(id, { state: 'missing' });
    }
    if (sockets && fresh) {
      appear();
      change({ found: [...firstFound(), ...(lab === 'git' ? [inGit()] : [])], imports: offers() });
    }
    change({ busy: false, at: Date.now() });
  }
  async function search() {
    change({ network: { state: 'busy', done: 0, range: '192.0.2.0/24' } });
    for (let i = 1; i <= 8; i++) {
      await pause(250);
      change({ network: { state: 'busy', done: i / 8, range: '192.0.2.0/24' } });
    }
    change({
      network: { state: 'done', done: null, range: '192.0.2.0/24' },
      found: [...discovery.found.filter(({ where }) => where !== 'network'), nearby()],
    });
  }

  const test = (plugin: PluginEntry, fields: Record<string, string>, old?: Connection) => {
    for (const [id, info] of Object.entries(plugin.connect?.fields ?? {}))
      if (!info.optional && info.default === undefined && !fields[id] && !old?.filled.includes(id) && !old?.fields[id])
        throw refuse(422, `${info.label ?? id} is missing`, { [id]: 'Missing' });
    const secrets = Object.entries(plugin.connect?.fields ?? {}).filter(([, { type }]) => type === 'secret');
    for (const [id] of secrets)
      if (fields[id] && !fields[id].includes(GOOD) && !fields[id].includes('\n'))
        throw refuse(403, `${plugin.name} does not accept this key (401)`);
    return secrets.map(([id]) => id).filter((id) => fields[id] || old?.filled.includes(id));
  };
  let polls = 0;
  let others: OtherUpdater[] = [
    {
      id: 'watchtower',
      name: 'Watchtower',
      logo: 'watchtower',
      active: lab !== 'calm' && lab !== 'git',
      facts: [
        { icon: 'clock', text: 'Every day at 04:00' },
        { icon: 'server', text: '1 machine' },
        { icon: 'close', text: 'No checks and no rollback' },
      ],
      steps: [],
    },
    { id: 'renovate', name: 'Renovate', logo: 'renovate', active: false, facts: [], steps: [] },
    { id: 'diun', name: 'Diun', logo: 'diun', active: false, facts: [], steps: [] },
  ];
  const seeRenovate = () => {
    const facts = [
      { icon: 'file', text: '.github/renovate.json5' },
      { icon: 'pull', text: '3 open pull requests' },
    ];
    others = others.map((one) => (one.id === 'renovate' && lab === 'git' ? { ...one, active: true, facts } : one));
  };
  const preview: ImportPreview = {
    apps: [
      { name: 'Jellyfin', app: 'jellyfin' },
      { name: 'Immich', app: 'immich' },
    ],
    links: [{ name: 'Router', address: 'http://192.0.2.1' }],
    connections: [
      { plugin: 'sonarr', name: 'Sonarr', state: 'ready' },
      { plugin: 'nextcloud', name: 'Nextcloud', state: 'refused', fault: 'Password not accepted' },
    ],
    checks: [{ name: 'Blog', target: 'https://blog.example.com', every: 60 }],
    pages: [{ name: 'Services', widgets: 8 }],
    rules: [],
    skipped: ['Widget “Weather” has no counterpart'],
    known: 3,
  };
  const alone: Record<string, number> = { prometheus: 9090, prowlarr: 9696, ollama: 11_434 };
  const applied: { name: string; input: unknown }[] = [];
  const log = (name: string) => (input: unknown) => void applied.push({ name, input });
  const connectionOf = (id: string) => list('connections').get(id) as unknown as Connection | undefined;

  const calls: Record<string, (input: any) => unknown> = {
    'dev.applied': () => applied,
    'plugins.turn'({ id, on }) {
      log('plugins.turn')({ id, on });
      save(id, { on });
      if (id === 'machines' && on && fresh) measure();
    },
    'plugins.rights': ({ id, rights }) => save(id, { rights: { ...stateNow(id).rights, ...rights } }),
    'plugins.settings'({ id, settings, ...rest }) {
      save(id, { ...rest, ...(settings && { settings: { ...stateNow(id).settings, ...settings } }) });
    },
    'plugins.accept': ({ id }) => save(id, { waiting: undefined }),
    'plugins.decline': ({ id }) => save(id, { waiting: { ...stateNow(id).waiting!, declined: true } }),
    async 'plugins.upload'({ name, text, replace }) {
      await pause(200);
      if (!text.includes('id:')) throw refuse(422, `${name}: "id" is missing`);
      if (!replace)
        throw refuse(409, 'The plugin Pool heater already uses the id pool-heater. Replace it or use another id');
      return { id: 'pool-heater' };
    },
    async 'plugins.add'({ source }) {
      await pause(300);
      if (!/^https:/.test(source)) throw refuse(422, `There is nothing at ${source}`);
      throw refuse(422, 'plugin.yaml, line 4: "widgets" needs a list\nplugin.yaml, line 9: unknown field "colour"');
    },
    'plugins.remove'({ id }) {
      put('plugins', [], [id]);
      catalog.splice(
        catalog.findIndex((one) => one.id === id),
        1,
      );
    },
    async 'connections.save'({ id, plugin, fields, app }) {
      await pause(500);
      const entry = entryOf(plugin);
      const old = id ? connectionOf(id) : undefined;
      const filled = test(entry, fields, old);
      if (plugin === 'github') seeRenovate();
      const open = Object.fromEntries(Object.entries(fields).filter(([name]) => !filled.includes(name)));
      const count = [...list('connections').values()].filter((one) => one.plugin === plugin).length;
      return link(
        linkOf(entry, {
          id: id ?? (count ? `${plugin}-${count + 1}` : plugin),
          fields: { ...old?.fields, ...open } as Record<string, string>,
          filled,
          version: '4.1.2',
          ...(app && { app }),
        }),
      );
    },
    'connections.remove'({ id }) {
      const old = connectionOf(id);
      put('connections', [], [id]);
      change({
        found: discovery.found.map((one) => (one.plugin === old?.plugin ? { ...one, state: 'new' } : one)),
      });
    },
    async 'connections.unlock'({ found }) {
      await pause(600);
      const one = discovery.found.find(({ id }) => id === found)!;
      return link(linkOf(entryOf(one.plugin), { app: one.app, filled: ['key'], fields: { address: one.address! } }));
    },
    'connections.signIn': () => ({
      code: 'WDJB-MJHT',
      link: 'https://github.com/login/device',
      until: Date.now() + 900_000,
      poll: 'poll-1',
    }),
    'connections.signed'() {
      if (++polls < 2) return { state: 'waiting' };
      seeRenovate();
      return { state: 'done', connection: link(linkOf(entryOf('github'), { filled: ['token'], about: 'alex' })) };
    },
    'connections.trusted': ({ id }) =>
      id === 'proxmox'
        ? [{ kind: 'certificate', place: '192.0.2.5:8006', fingerprint: 'A1:B2:C3:D4', since: Date.now() }]
        : [],
    'connections.trust'({ id, fingerprint }) {
      const old = connectionOf(id);
      if (fingerprint && old) link({ ...old, state: 'connected', changed: undefined, fault: undefined });
    },
    'discovery.scan'({ network }) {
      if (network) return void search();
      if (scanned) sockets = true;
      void scan();
    },
    async 'discovery.seek'({ plugins }) {
      await pause(900);
      for (const plugin of plugins as string[]) {
        const port = alone[plugin];
        const isKnown = discovery.found.some((one) => one.plugin === plugin);
        const entry = entryOf(plugin);
        if (!port || isKnown || [...list('connections').values()].some((one) => one.plugin === plugin)) continue;
        const address = `http://192.0.2.20:${port}`;
        const needs = Object.entries(entry.connect!.fields).flatMap(([name, { type, optional }]) =>
          type === 'secret' && !optional ? [name] : [],
        );
        const isOn = stateNow(plugin).on && !needs.length;
        const one = { id: `${plugin}@192.0.2.20`, plugin, name: entry.name, address, where: 'network' as const };
        change({
          found: [
            ...discovery.found,
            { ...one, unlock: false, needs, fresh: false, state: isOn ? ('connected' as const) : ('new' as const) },
          ],
        });
        if (isOn) link(linkOf(entry, { from: 'found', fields: { address }, filled: [] }));
      }
    },
    'discovery.ignore': ({ id, ignored }) =>
      change({
        found: discovery.found.map((one) =>
          one.id === id ? { ...one, fresh: false, state: ignored ? 'ignored' : 'new' } : one,
        ),
      }),
    async 'discovery.join'({ id }) {
      await pause(500);
      change({ found: discovery.found.map((one) => (one.id === id ? { ...one, join: undefined } : one)) });
    },
    async 'imports.preview'() {
      await pause(300);
      return preview;
    },
    async 'imports.apply'({ id }) {
      await pause(500);
      change({ imports: discovery.imports.map((one) => (one.id === id ? { ...one, done: Date.now() } : one)) });
      return { done: ['1 page', '1 link', '1 connection'], failed: [] };
    },
    'setup.pages': () =>
      [
        ['home', 'Home', 'home', 14],
        ['media', 'Media', 'play', 9],
        ['machines', 'Machines', 'server', 11],
        ['storage', 'Storage', 'database', 8],
      ].map(([id, name, icon, widgets]) => ({
        id,
        name,
        icon,
        widgets,
        sizes: Array.from({ length: Number(widgets) }, (_, i) => (i === 7 ? '2x2' : i % 3 === 1 ? '2x1' : '1x1')),
      })),
    async 'setup.finish'({ pages }) {
      await pause(200);
      finish(pages);
    },
    'updates.others': () => others,
    'updates.take'({ from }) {
      log('updates.take')({ from });
      others = others.map((one) => (one.id === from ? { ...one, active: false } : one));
    },
    'updates.rules': log('updates.rules'),
  };
  return {
    calls,
    docs: { discovery: () => discovery },
    begin() {
      if (scanned) return;
      scanned = true;
      if (fresh) void scan();
    },
    states(on: ReadonlySet<string>): PluginState[] {
      return catalog.map((entry) => ({
        ...stateOf(entry, on.has(entry.id)),
        ...(entry.id === 'telegram' &&
          !fresh && { waiting: { version: '1.3.0', rights: ['Connect to files.example.com'] } }),
      }));
    },
    links(): Connection[] {
      if (fresh) return [];
      return [
        linkOf(entryOf('proxmox'), {
          state: 'failed',
          fault: 'The certificate of 192.0.2.5:8006 has changed',
          fields: { address: 'https://192.0.2.5:8006' },
          filled: ['token'],
          changed: {
            kind: 'certificate',
            place: '192.0.2.5:8006',
            before: 'A1:B2:C3:D4:E5:F6:07:18:29:3A:4B:5C:6D:7E:8F:90:A1:B2:C3:D4',
            now: '90:8F:7E:6D:5C:4B:3A:29:18:07:F6:E5:D4:C3:B2:A1:90:8F:7E:6D',
          },
        }),
        linkOf(entryOf('sonarr'), {
          fields: { address: 'http://sonarr:8989' },
          filled: ['key'],
          version: '4.1.2',
          app: 'sonarr',
        }),
        linkOf(entryOf('sonarr'), {
          id: 'sonarr-2',
          name: 'Sonarr 4K',
          state: 'refused',
          fault: 'Sonarr does not accept this key (401)',
          fields: { address: 'http://sonarr-4k:8989' },
          filled: [],
        }),
      ];
    },
  };
}
export type Setup = ReturnType<typeof createSetup>;
