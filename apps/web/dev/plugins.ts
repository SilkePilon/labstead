import type { Connection, Found, ImportOffer, Platform, PluginEntry, PluginState } from '@labstead/protocol';
import type { Guide } from '@labstead/sdk';

type Own = Partial<PluginEntry> & Pick<PluginEntry, 'id' | 'name' | 'what' | 'group'>;
const entry = (own: Own): PluginEntry => ({
  about: `${own.what}.`,
  version: '1.2.0',
  from: 'labstead',
  reach: [],
  sees: [],
  provides: [],
  details: [],
  kinds: [],
  abilities: {},
  connect: null,
  settings: {},
  collectors: [{ id: 'state', every: '30s' }],
  actions: [],
  questions: [],
  alerts: [],
  widgets: [],
  pages: [],
  notifies: false,
  assistant: null,
  ...own,
});
const guide = (own: Partial<Guide> & Pick<Guide, 'get' | 'steps'>): Guide => ({
  access: 'Read only',
  docs: 'https://docs.example.com/',
  ...own,
});
type Connect = NonNullable<PluginEntry['connect']>;
const connect = (fields: Connect['fields'], help: Guide, more: Partial<Connect> = {}): Connect => ({
  via: 'http',
  fields,
  signIn: false,
  optional: false,
  guide: help,
  ...more,
});
const address = (example: string) => ({ type: 'address', label: 'Address', example }) as const;
const key = { type: 'secret', label: 'API key' } as const;
const action = (id: string, name: string, on: string, rule: 'allow' | 'ask' = 'ask', what?: string) => ({
  id,
  name,
  what,
  on,
  rule,
  permission: 'change' as const,
});

export const morePlugins: PluginEntry[] = [
  entry({
    id: 'machines',
    name: 'Machines',
    icon: 'server',
    what: 'Processor, memory, disks and sensors',
    about:
      'Reads processor, disks and temperatures of every machine. On Docker it starts a small helper container with access to the machine.',
    group: 'Machines',
    standard: true,
    sees: ['machine'],
    provides: ['machine', 'disk', 'pool'],
  }),
  entry({
    id: 'system',
    name: 'System updates',
    icon: 'update',
    what: 'Packages and firmware of every machine',
    about: 'Finds and installs updates of the operating system and firmware on every machine that can run a command.',
    group: 'Machines',
    standard: true,
    sees: ['app', 'machine'],
    provides: ['update'],
  }),
  entry({
    id: 'proxmox',
    name: 'Proxmox VE',
    logo: 'proxmox',
    what: 'Virtual machines and containers',
    group: 'Cluster',
    provides: ['platform', 'machine', 'volume'],
    connect: connect(
      { address: address('https://192.0.2.5:8006'), token: { type: 'secret', label: 'API token' } },
      guide({
        get: 'Create an API token',
        steps: ['Open *Shell* of a node in Proxmox VE', 'Paste the command below and press Enter', 'Copy the token'],
        access: 'Read only, or with control',
        commands: [
          {
            label: 'Read only',
            text: 'pveum user add labstead@pve\npveum acl modify / --users labstead@pve --roles PVEAuditor\npveum user token add labstead@pve site --privsep 0',
            what: 'Creates a user, gives it the role PVEAuditor and makes a token',
          },
        ],
        open: { label: 'Open Proxmox', path: '/' },
      }),
    ),
  }),
  entry({
    id: 'ssh',
    name: 'SSH',
    icon: 'terminal',
    what: 'Any Linux machine',
    about: 'Reads status, disks and updates of a Linux machine over SSH.',
    group: 'Machines',
    provides: ['machine', 'disk'],
    abilities: { terminal: ['machine'], run: ['machine'] },
    connect: connect(
      {
        address: address('192.0.2.10'),
        user: { type: 'text', default: 'labstead' },
        key: { type: 'secret', label: 'Private key', optional: true },
        password: { type: 'secret', optional: true },
        runs: {
          type: 'choice',
          label: 'Usually',
          choices: { always: 'Always on', sometimes: 'Sleeps' },
          default: 'always',
        },
      },
      guide({
        get: 'Create user and key',
        steps: [
          'Open a terminal on the machine',
          'Run the command below',
          'Copy the key that it prints into *Private key*',
        ],
        access: 'Status, updates, reboot',
        why: 'The user may run a short list of commands as root',
        commands: [{ label: 'Create user and key', text: 'sudo useradd -m labstead\nssh-keygen -t ed25519 -f key' }],
      }),
      { via: 'ssh' },
    ),
  }),
  entry({
    id: 'sonarr',
    name: 'Sonarr',
    logo: 'sonarr',
    what: 'Upcoming episodes and missing items',
    about: 'Shows upcoming releases and missing items, and starts new searches.',
    group: 'Media',
    provides: ['release', 'missing'],
    connect: connect(
      { address: address('http://sonarr:8989'), key },
      guide({
        get: 'Get API key',
        steps: ['Open *Settings*, then *General*', 'Copy the *API Key* under *Security*'],
        access: 'Full access',
        why: 'Sonarr has one key for everything',
        wide: true,
        open: { label: 'Open Sonarr', path: '/settings/general' },
      }),
    ),
    settings: {
      days: { type: 'number', label: 'Days ahead', unit: 'days', min: 1, max: 60, default: 14, what: 'For releases' },
      specials: { type: 'flag', label: 'Specials', default: false, what: 'Also show episodes outside a season' },
      order: { type: 'choice', label: 'Order', choices: { date: 'Date', name: 'Name' }, default: 'date' },
    },
    actions: [
      action('search', 'Start searches', 'missing', 'allow'),
      action('remove', 'Remove items', 'missing', 'ask', 'Deletes the files too'),
    ],
    questions: [{ id: 'coming', what: 'What comes out soon', output: {}, list: true }],
    alerts: [{ id: 'stuck', on: 'missing', field: 'since', title: 'Stuck' } as never],
  }),
  entry({
    id: 'jellyfin',
    name: 'Jellyfin',
    logo: 'jellyfin',
    what: 'Active streams',
    about: 'Shows active streams with device and quality before a restart.',
    group: 'Media',
    provides: ['stream'],
    connect: connect(
      { address: address('http://jellyfin:8096'), key },
      guide({
        get: 'Get API key',
        steps: [
          'Open *Dashboard*, then *API Keys*',
          'Select *New API Key* and enter a name',
          'Copy the key from the list',
        ],
        access: 'Administrator',
        why: 'Jellyfin has no read-only keys',
        wide: true,
        open: { label: 'Open Jellyfin', path: '/web/#/dashboard/keys' },
      }),
    ),
    actions: [action('stop', 'Stop streams', 'stream')],
  }),
  entry({
    id: 'prometheus',
    name: 'Prometheus',
    logo: 'prometheus',
    what: 'Long history of measurements',
    group: 'Metrics',
    provides: ['stat'],
    connect: connect(
      { address: address('http://192.168.1.10:9090') },
      guide({ get: 'Find address', steps: ['Use the address that opens Prometheus'] }),
    ),
  }),
  entry({
    id: 'prowlarr',
    name: 'Prowlarr',
    logo: 'prowlarr',
    what: 'Indexers and their faults',
    group: 'Media',
    provides: ['stat'],
    connect: connect(
      { address: address('http://prowlarr:9696'), key },
      guide({ get: 'Get API key', steps: ['Open *Settings*, then *General*', 'Copy the *API Key*'] }),
    ),
  }),
  entry({
    id: 'nextcloud',
    name: 'Nextcloud',
    logo: 'nextcloud',
    what: 'Storage per user',
    group: 'Files',
    provides: ['quota'],
    connect: connect(
      {
        address: address('https://cloud.example.com'),
        name: { type: 'text', label: 'Name' },
        password: { type: 'secret', label: 'App password' },
      },
      guide({ get: 'Get app password', steps: ['Open *Personal settings*, then *Security*', 'Create a password'] }),
    ),
  }),
  entry({
    id: 'github',
    name: 'GitHub',
    logo: 'github-light',
    what: 'Commits and pull requests',
    group: 'Code',
    provides: ['change', 'pullRequest'],
    reach: ['api.github.com'],
    connect: connect(
      {
        token: { type: 'secret', label: 'Access token', optional: true },
        address: { type: 'address', label: 'API address', default: 'https://api.github.com' },
      },
      guide({
        get: 'Get access token',
        steps: ['Open the page below', 'Choose the repositories', 'Select *Generate token*, then copy it'],
        open: { label: 'Create token', url: 'https://github.com/settings/personal-access-tokens/new' },
      }),
      { signIn: true },
    ),
    actions: [action('merge', 'Merge pull requests', 'pullRequest')],
  }),
  entry({
    id: 'telegram',
    name: 'Telegram',
    logo: 'telegram',
    what: 'Alerts in Telegram',
    group: 'Notifications',
    reach: ['api.telegram.org'],
    notifies: true,
    collectors: [],
    connect: connect(
      { token: { type: 'secret', label: 'Bot token' } },
      guide({ get: 'Get bot token', steps: ['Open *BotFather* and send */newbot*', 'Copy the token'] }),
    ),
  }),
  entry({
    id: 'homeassistant',
    name: 'Home Assistant',
    logo: 'home-assistant',
    what: 'Lights, sensors and switches',
    group: 'Home',
    provides: ['light', 'sensor'],
    connect: connect(
      { address: address('http://homeassistant:8123'), token: { type: 'secret', label: 'Access token' } },
      guide({ get: 'Get access token', steps: ['Open the user profile, then *Security*', 'Select *Create token*'] }),
    ),
  }),
  entry({
    id: 'pool-heater',
    name: 'Pool heater',
    icon: 'temp',
    what: 'Water temperature',
    group: 'Home',
    from: 'own',
    version: '0.1.0',
    provides: ['sensor'],
    connect: connect({ address: address('http://192.0.2.20') }, guide({ get: 'Find address', steps: ['See the app'] })),
    actions: [action('start', 'Start heater', 'sensor')],
  }),
  ...(
    [
      ['claude', 'Claude', 'claude-ai', 'AI assistant by Anthropic'],
      ['openai', 'OpenAI', 'openai', 'AI assistant by OpenAI'],
      ['gemini', 'Gemini', 'gemini', 'AI assistant by Google'],
    ] as const
  ).map(([id, name, logo, what]) =>
    entry({
      id,
      name,
      logo,
      what,
      group: 'Assistant',
      collectors: [],
      connect: connect({ key }, guide({ get: 'Get API key', steps: ['Open *API keys*', 'Copy the key'] })),
      settings: { limit: { type: 'number', label: 'Monthly limit', unit: 'USD', min: 0, optional: true } },
      assistant: { api: 'anthropic', models: 'list', paid: true } as never,
    }),
  ),
  entry({
    id: 'ollama',
    name: 'Ollama',
    logo: 'ollama',
    what: 'Local AI assistant',
    group: 'Assistant',
    collectors: [],
    connect: connect(
      {
        address: address('http://192.0.2.10:11434'),
        key: { type: 'secret', label: 'Access token', optional: true, what: 'Only when a proxy asks for one' },
      },
      guide({
        get: 'Set up Ollama',
        steps: ['Set *OLLAMA_HOST* to `0.0.0.0`', 'Get a model that can use tools'],
        commands: [{ label: 'Get a model', text: 'ollama pull qwen3.5:9b' }],
      }),
    ),
    assistant: { api: 'openai-compatible', models: 'list' } as never,
  }),
];

export const stateOf = ({ id, version }: PluginEntry, on: boolean): PluginState => ({
  id,
  on,
  version,
  rights: {},
  settings: {},
  refresh: null,
  keep: 90,
  updates: 'auto',
  alerts: true,
  memory: on ? 900_000 : 0,
});
export const linkOf = (plugin: PluginEntry, own: Partial<Connection>): Connection => ({
  id: plugin.id,
  plugin: plugin.id,
  name: plugin.name,
  state: 'connected',
  fields: {},
  filled: [],
  from: 'user',
  since: Date.now(),
  checked: Date.now(),
  ...own,
});

const seen = (plugin: string, name: string, logo: string, own: Partial<Found> = {}): Found => ({
  id: `${plugin}@${plugin}`,
  plugin,
  name,
  logo,
  address: `http://${plugin}:8080`,
  app: plugin,
  where: 'container',
  unlock: false,
  needs: ['key'],
  fresh: false,
  state: 'new',
  ...own,
});
export const firstFound = (): Found[] => [
  seen('sonarr', 'Sonarr', 'sonarr', { address: 'http://sonarr:8989', unlock: true }),
  seen('jellyfin', 'Jellyfin', 'jellyfin', { address: 'http://jellyfin:8096' }),
  seen('nextcloud', 'Nextcloud', 'nextcloud', { needs: ['name', 'password'] }),
  seen('homeassistant', 'Home Assistant', 'home-assistant', {
    needs: ['token'],
    join: { network: 'smart_home', ready: true },
  }),
];
export const inGit = (): Found =>
  seen('github', 'GitHub', 'github-light', { id: 'github@github.com', app: undefined, where: 'git', apps: 30 });
export const nearby = (): Found =>
  seen('proxmox', 'Proxmox VE', 'proxmox', {
    id: 'proxmox@192.0.2.5',
    address: 'https://192.0.2.5:8006',
    app: undefined,
    where: 'network',
    needs: ['token'],
  });
export const offers = (): ImportOffer[] => [
  {
    id: 'homepage',
    name: 'Homepage',
    logo: 'homepage',
    about: 'Services, widgets and bookmarks',
    app: 'homepage',
    ready: true,
    files: [{ name: 'services.yaml', what: 'with the services' }],
    done: null,
  },
  {
    id: 'homarr',
    name: 'Homarr',
    logo: 'homarr',
    about: 'Boards and apps',
    ready: false,
    files: [{ name: 'db.sqlite', what: 'the database' }],
    done: null,
  },
];
export const platformsOf = (missing: boolean): Platform[] => [
  {
    id: 'docker',
    name: 'Docker',
    logo: 'docker',
    plugin: 'docker',
    state: 'waiting',
    ...(missing && {
      missing: {
        reason: 'missing',
        text: 'The Docker socket is not available in this container',
        steps: [
          {
            text: 'Add this line to *volumes* in `compose.yaml`',
            copy: '- /var/run/docker.sock:/var/run/docker.sock',
          },
          { text: 'Start the container again', copy: 'docker compose up -d' },
        ],
      },
    }),
  },
  {
    id: 'kubernetes',
    name: 'Kubernetes',
    logo: 'kubernetes',
    plugin: 'kubernetes',
    state: 'waiting',
    missing: {
      reason: 'missing',
      text: 'This site does not run in a cluster',
      steps: [
        {
          text: 'Install it in the cluster with Helm',
          copy: 'helm install labstead oci://ghcr.io/example/labstead',
        },
      ],
    },
  },
  {
    id: 'proxmox',
    name: 'Proxmox VE',
    logo: 'proxmox',
    plugin: 'proxmox',
    state: 'waiting',
    missing: { reason: 'address', text: 'Needs an address and a token', steps: [] },
  },
];
