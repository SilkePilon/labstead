# Connecting

`connect` says what a plugin needs to reach a service. The site makes the form, the explanation and the test from it. One plugin can have several connections, for example two Docker hosts. Each runs on its own, with its own box.

```ts part
connect: {
  fields: {
    address: { type: 'address', label: 'Address', example: 'https://git.example.com' },
    token: { type: 'secret', label: 'Access token' },
  },
  headers: { Authorization: 'token {token}' },
  guide: {
    get: 'Get access token',
    steps: [
      'Open *Settings*, then *Applications*',
      'Enter a name and choose *Read* for *repository*',
      'Select *Generate token* and copy it',
    ],
    access: 'Read only',
    open: { label: 'Open settings', path: '/user/settings/applications' },
    docs: 'https://forgejo.org/docs/latest/user/authentication/',
  },
  test: async (lab) => {
    const { version } = await lab.get<{ version: string }>('/api/v1/version');
    await lab.get('/api/v1/user/repos', { query: { limit: 1 } });
    return { version };
  },
},
```

A plugin without `connect` runs as soon as it is turned on.

## Fields

| Type | For |
|---|---|
| `address` | Where the service is. Requests with a path go there |
| `secret` | A key or password. Stored encrypted, and never given to the plugin |
| `text` | A user name or another plain value |
| `choice` | One of a few options |

`optional` and `default` work as usual. Values that are not secret are in `lab.config`.

## Keys

The plugin never sees a key. Write `{name}` in `headers` or `query`, and the site fills it in when a request leaves:

```ts part
connect: {
  fields: {
    address: { type: 'address', label: 'Address' },
    key: { type: 'secret', label: 'API key' },
  },
  query: { apikey: '{key}' },
  guide: {
    get: 'Find API key',
    steps: ['Open *Settings*, then *General*', 'Copy the key under *Security*'],
    access: 'Everything',
    wide: true,
    why: 'The service has one key for everything',
    docs: 'https://docs.example.com/api',
  },
  test: async (lab) => lab.get('/api/status'),
},
```

For a user name and password, use `basic: { user: '{user}', password: '{password}' }`.

When a key has to go somewhere else, `lab.secret('key')` gives a mark that is replaced on the way out. It works in headers, the query, JSON, forms and commands.

```ts lab
await lab.post('/login', { user: lab.config.user, password: lab.secret('password') });
```

A key only travels to the address of the connection and to hosts in `reach`.

### Services with a session

Some services want a login first. `session` does it, and the site asks again when it has ended. `cookies: true` keeps cookies between requests.

```ts part
connect: {
  fields: {
    address: { type: 'address', label: 'Address' },
    password: { type: 'secret', label: 'Password' },
  },
  guide: {
    get: 'Find password',
    steps: ['Open *Settings*, then *Access*', 'Create an *app password* and copy it'],
    access: 'Read only',
    docs: 'https://docs.example.com/login',
  },
  session: async (lab) => {
    const { token } = await lab.post<{ token: string }>('/api/login', { password: lab.secret('password') });
    return { headers: { 'X-Session': token }, ttl: '20m' };
  },
  test: async (lab) => lab.get('/api/status'),
},
```

## The guide

Every field of type `secret` needs a guide. It opens next to the field.

| Part | Rule |
|---|---|
| `get` | The button. Starts with Get, Create, Find, Choose, Set up or About |
| `steps` | 2 to 4 steps of at most 78 characters. Names of buttons and pages stand between asterisks, exactly as the service writes them |
| `access` | What the key may do. Ask for the least that works |
| `wide`, `why` | When the service has nothing smaller. `why` explains it |
| `open` | A button to the right page: a `path` in the service, or a full `url`. Its `label` has at most 15 characters, such as Open API keys |
| `commands` | Commands to copy, for example to create a user |
| `docs` | The official documentation |

The steps and commands also become a prompt for AI agents, together with what the site knows about the app: platform, folder in Git and address. So every step has to be clear without a picture. The person reads the prompt before it can be copied.

## The test

`test` runs before a connection is saved and each time it starts. Make one small request that needs the key. When it fails, the connection is not saved.

Its answer is optional: `name`, `version`, `about`, `cannot` for actions this key does not allow, and [`same`](tools.md#say-who-a-service-is), which prevents connecting one service twice.

After a wrong key the connection waits for a new one. After other failures the site tries again, first after 5 seconds and later every 5 minutes.

## Signing in

With a service that supports the device flow of OAuth, people sign in with a code instead of a key. The token goes in the first `secret` field, and it is renewed when it ends. Keep the guide for people who prefer a key.

```ts part
connect: {
  fields: { token: { type: 'secret', label: 'Access token', optional: true } },
  headers: { Authorization: 'Bearer {token}' },
  signIn: {
    url: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    device: 'https://github.com/login/device/code',
    client: 'public-client-id',
    scopes: ['repo'],
  },
  test: async (lab) => {
    const { login } = await lab.get<{ login: string }>('https://api.github.com/user');
    return { about: login };
  },
},
```

`client` is public, so it can be in the code. A service that needs a client secret for this does not fit.

Some services have an own way with a code, such as Plex. Name the addresses instead. `pin` answers with an `id` and a `code`, and `check` with the key as soon as the person is ready. `{client}` is a new id for each sign-in:

```ts part
connect: {
  fields: {
    address: { type: 'address', label: 'Address' },
    token: { type: 'secret', label: 'Token', optional: true },
  },
  signIn: {
    pin: 'https://service.example.com/api/pins',
    check: 'https://service.example.com/api/pins/{id}',
    link: 'https://service.example.com/link?pin={code}',
    token: 'authToken',
    headers: { 'X-Client': '{client}' },
  },
  test: async (lab) => lab.get('/status'),
},
```

## Other ways than HTTP

`via` chooses how the connection works. `address` and the other fields have fixed names then.

| `via` | Fields | Gives |
|---|---|---|
| `http` | `address` | `lab.get`, `lab.fetch`, `lab.events`, `lab.socket` |
| `docker` | `address`: a socket, `tcp://`, `https://` or `ssh://` | The same, over the Docker socket |
| `kubernetes` | Nothing in a cluster, else `kubeconfig`, or `address` and `token` | The same, for the cluster |
| `ssh` | `address`, `user`, `key` or `password` | `lab.ssh` |
| `mqtt` | `address`, `user`, `password` | `lab.mqtt` |
| `snmp` | `address`, `version`, `community` | `lab.snmp` |
| `none` | | No network |

All names of fields are in the [documentation of the host](../../apps/server/src/host/README.md#names-of-fields).

## Certificates

Many services at home have a certificate that nobody signed. Inside the home network the site accepts it the first time and remembers it. When it changes later, the connection stops and the site asks if that is right. SSH works the same way. A plugin does nothing for this.

## Finding a service

With `finds`, the site recognizes the service and offers to connect it.

```ts part
finds: {
  images: ['jellyfin/jellyfin', 'linuxserver/jellyfin'],
  charts: ['jellyfin'],
  port: 8096,
  probe: { path: '/System/Info/Public', contains: 'Jellyfin' },
},
```

| Part | What it does |
|---|---|
| `images` | Matches containers and pods. Registry and tag do not matter, and `name/*` matches every image of a maker |
| `charts` | Matches Helm charts by name |
| `port`, `ports` | Where the service listens |
| `path`, `https` | Where its address starts, and when it only speaks HTTPS |
| `probe` | One request without a key, to be sure. `status`, `header` and `contains` say what the answer must have |
| `names` | Names the service usually has at home next to its id, such as `pi.hole`. A name without a dot is tried in the domains of the home |
| `mdns` | Names under which the service announces itself, such as `_ssh._tcp` |
| `sockets` | Paths of sockets on the machine |
| `inCluster` | The plugin is for the cluster the site runs in |
| `git` | Hosts of repositories, such as `github.com`. Found when an app is managed from a repository there, see [Git services](#git-services) |
| `name`, `logo` | The name and logo of this service, when one plugin works with several |

Several ways can stand in a list.

### Finding the address

When a plugin is on and its service does not run in a known container, the site looks for the address by itself. In this order, until it finds one:

1. Names: those in `names`, and the id of the plugin in the domains of the home, such as `grafana.lan`, `grafana.local` or `grafana.example.com` when other apps are there
2. The machines, the hosts of other connections and the server of the site, on `port` and `ports`
3. The home network, on the same ports, and what answers to `mdns`

An answer only counts when it fits the `probe`, because an open port alone says too little. So a plugin without a `probe` is never searched for. Addresses outside of the home are left out, and no key is sent.

Found, and no key is needed: the site connects it. Found, and a key is needed: the address is filled in. Not found: the address is asked, as usual. After somebody removes a connection, the site does not make it again until the plugin is turned off and on.

The search for everything, **Search network** in the setup, only happens when somebody asks for it.

### Git services

`git` holds the known hosts of a service. An entry with `match` can read a part of the address and fill in the address of the connection with it:

```ts part
finds: [
  {
    git: [
      'git.example.com',
      { match: 'ssh.example.com/v3/{team}', address: 'https://git.example.com/{team}' },
    ],
  },
  { port: 3000, probe: { path: '/api/v1/settings/api', contains: '"default_git_trees_per_page"' } },
],
```

For every other host the site asks once which service it is, with the `probe` of each plugin that has `git`. It also tries the folders in the address, and the web address when the repository is used over SSH. A server that runs in the same home stays one entry.

### Reading the key from the app

When the site can look into the container, it can offer to fill in the key. Name the place:

```ts part
connect: {
  fields: {
    address: { type: 'address', label: 'Address' },
    key: { type: 'secret', label: 'API key', optional: true },
  },
  test: async (lab) => lab.get('/api/v3/system/status'),
},
finds: {
  images: ['linuxserver/sonarr'],
  port: 8989,
  unlock: [
    { field: 'key', env: 'SONARR__AUTH__APIKEY' },
    { field: 'key', file: '/config/config.xml', pattern: '<ApiKey>(\\w+)</ApiKey>' },
  ],
},
```

Some services can make a key with a command. Then it has only the rights that this plugin needs:

```ts part
connect: {
  fields: {
    address: { type: 'address', label: 'Address' },
    key: { type: 'secret', label: 'API key', optional: true },
  },
  test: async (lab) => lab.get('/api/status'),
},
finds: {
  images: ['example/service'],
  unlock: [
    {
      field: 'key',
      run: 'service-cli keys add labstead --read-only',
      makes: 'Creates a key in the service that can only read',
      pattern: '^Key: (\\S+)$',
    },
  ],
},
```

People read `makes` before they say yes. The command has to work a second time too, for example after the connection was removed.

The first one that gives a value wins. `env` reads a variable of the container and `file` a file in it. `pattern` takes the first group out of the text. `value` fills in something fixed. This only happens after a click.

## Using the connection of another plugin

Argo CD runs in Kubernetes. With `needs: 'kubernetes'` its requests go through the connection of that plugin, and nobody has to enter anything. There is one connection for each cluster.

```ts part
needs: 'kubernetes',
connect: {
  test: async (lab) => {
    const { items } = await lab.get<{ items: unknown[] }>('/apis/argoproj.io/v1alpha1/applications');
    return { about: `${items.length} apps` };
  },
},
```
