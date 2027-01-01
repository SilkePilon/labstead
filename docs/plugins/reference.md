# Reference

Every part of `definePlugin` and everything in `lab`. The types in `packages/sdk/src/plugin.ts` and `packages/sdk/src/lab.ts` are the exact definition, and the editor shows them while typing.

## A complete plugin

```ts
import { app, definePlugin, HttpError } from '@labstead/sdk';

interface Status {
  version: string;
  healthy: boolean;
}

export default definePlugin({
  id: 'my-service',
  name: 'My service',
  what: 'State and version',
  about: 'Shows if the service runs, and restarts it.',
  group: 'Other',
  icon: 'box',
  provides: { app },
  connect: {
    fields: { address: { type: 'address', label: 'Address' } },
    test: async (lab) => {
      const { version } = await lab.get<Status>('/status');
      return { version };
    },
  },
  collect: {
    status: {
      every: '30s',
      run: async (lab) => {
        const { version, healthy } = await lab.get<Status>('/status');
        return { app: { id: 'my-service', name: 'My service', version, state: healthy ? 'running' : 'down' } };
      },
    },
  },
  actions: {
    restart: {
      on: 'app',
      run: async (lab) => {
        await lab.post('/restart').catch((error: unknown) => {
          if (error instanceof HttpError && error.status === 404) throw new Error('This version cannot restart');
          throw error;
        });
        lab.refresh('status');
      },
    },
  },
});
```

## About the plugin

| Part | What |
|---|---|
| `id` | Small letters, digits and dashes. The name of the folder |
| `name` | 2 to 24 characters |
| `version` | Such as `1.2.0`. Left out, it is the version of the site |
| `what` | What it shows, in at most 48 characters |
| `about` | One or two sentences |
| `group` | `Cluster`, `Machines`, `Storage`, `Metrics`, `Media`, `Network`, `Home`, `Code`, `Files`, `Security`, `Databases`, `Notifications`, `Assistant` or `Other` |
| `logo` | A name from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons). A `logo.svg` in the folder works too |
| `icon` | For a plugin without a logo. The names are in `packages/sdk/src/icons.ts` |
| `needs` | The plugin whose connection this one uses, see [Connecting](connect.md#using-the-connection-of-another-plugin) |
| `standard` | `true` for a plugin that belongs to every home, such as Machines. Only for our own plugins |
| `popular` | 0 to 100, how many homelabs use the service. Long lists start with the highest |
| `reach` | Other hosts it talks to, see below |
| `sees` | Kinds of other plugins it reads |
| `connect`, `finds` | See [Connecting](connect.md) |
| `widgets`, `pages` | See [Widgets and pages](widgets.md) |
| `platform` | Only for what runs apps, such as Docker. Help for when the site cannot reach it during the setup |

### reach

A plugin can only talk to the address of its connection. Name every other host:

```ts part
reach: ['api.github.com', 'downloads.example.com:8443', '{site}.example.com'],
connect: {
  fields: { site: { type: 'text', label: 'Site' } },
  test: async (lab) => lab.get('https://api.github.com/zen'),
},
```

`*.example.com` allows all names below it and `local` every address in the home network. People see this list, and a new host in an update needs their approval. So keep it short.

## Data

### provides and collect

`provides` names the kinds, `collect` reads them. A collector returns the complete list. What is missing in the next answer is gone.

```ts part
provides: { stream, app },
collect: {
  streams: {
    every: '10s',
    gives: ['stream'],
    run: async (lab) => {
      const list = await lab.get<{ id: string; title: string }[]>('/sessions');
      return { stream: list.map(({ id, title }) => ({ id, name: title })) };
    },
  },
  about: {
    every: '1h',
    gives: ['app'],
    run: async (lab) => {
      const { version } = await lab.get<{ version: string }>('/info');
      return { app: { id: 'server', name: 'Server', state: 'running', version } };
    },
  },
},
```

| Part | What |
|---|---|
| `every` | 5 seconds or more. Slower when nobody looks at the site |
| `gives` | Which kinds it returns. Needed when there are several collectors |
| `details` | `true` when it only adds fields to items that another collector or plugin gives |
| `setting` | The name of a setting that holds the interval |

When a collector fails, the last values stay and the site says how old they are.

### watch

Runs all the time, for services that tell about changes themselves. Give new values with `lab.publish`, or read again with `lab.refresh`.

```ts part
watch: async (lab) => {
  for await (const { event } of lab.events('/events')) {
    if (event === 'changed') lab.refresh('status');
  }
},
collect: {
  status: { every: '5m', gives: ['app'], run: async (lab) => ({ app: await lab.get('/app') }) },
},
```

When it ends or fails, it starts again. Keep a slow collector next to it, in case an event gets lost.

### rank

When two plugins know the same thing, the value of the highest number is used: `rank: { machine: 40 }`. Without it, 0.

### settings

Shown in the settings of the plugin. Every setting needs a `default` or `optional`. They arrive in `lab.settings`.

```ts part
settings: {
  days: { type: 'count', label: 'Days', default: 7, min: 1, max: 90 },
  sort: { type: 'choice', label: 'Order', choices: { name: 'Name', size: 'Size' }, default: 'name' },
},
```

For a list that people fill in, use `rows` with the fields of one row. It arrives as an array. `plugins/prometheus` uses it for own queries.

### alerts

Kinds have alerts already. Add one when this service needs something special:

```ts part
provides: { sensor },
alerts: {
  hot: {
    on: 'sensor',
    field: 'value',
    above: 30,
    for: '5m',
    title: '{name} is warm',
    why: '{value}',
    tone: 'look',
  },
},
```

### questions

For the assistant and agents, when the answer is not in an item. Also a source for widgets.

```ts part
provides: { volume },
questions: {
  copies: {
    what: 'On which machines the copies of a volume are',
    on: 'volume',
    output: { machine: { type: 'text' }, state: { type: 'text' } },
    list: true,
    cache: '1m',
    run: async (lab, { item }) => lab.get(`/volumes/${encodeURIComponent(item!.id)}/copies`),
  },
},
```

## Actions

`actions` and `updates` are in [Actions and updates](actions-and-updates.md).

## Abilities

Each has `on`, the kinds it works for.

### logs

```ts part
logs: {
  on: ['app'],
  read: async function* (lab, { item, query }) {
    const answer = await lab.fetch(`/apps/${encodeURIComponent(item.id)}/logs`, {
      query: { tail: query.lines ?? 200, follow: query.follow ?? false },
    });
    for await (const text of answer.lines()) yield { text, time: Date.now() };
  },
},
```

`query` has `since`, `until`, `lines`, `search` and `follow`. The site cuts off and searches again, so a service that cannot do that may ignore them.

### terminal, runner and files

`terminal` opens a shell, `runner` runs one command, and `files` reads and writes. Other plugins use `runner` and `files` too: system updates run through whatever can run commands on a machine.

```ts part
connect: {
  via: 'ssh',
  fields: {
    address: { type: 'address', label: 'Address' },
    user: { type: 'text', label: 'User' },
    key: { type: 'secret', label: 'Private key', optional: true },
  },
  test: async (lab) => {
    const { out } = await lab.ssh.run('uname -sr');
    return { version: out.trim() };
  },
},
terminal: { on: ['machine'], open: (lab, { cols, rows }) => lab.ssh.shell({ cols, rows }) },
runner: { on: ['machine'], run: (lab, { command, options }) => lab.ssh.stream(command, options) },
files: {
  on: ['machine'],
  read: (lab, { path }) => lab.ssh.read(path),
  write: (lab, { path, data }) => lab.ssh.write(path, data),
},
```

### inspect

Tells the variables and labels of a container. The site uses it to [read a key](connect.md#reading-the-key-from-the-app).

```ts part
inspect: {
  on: ['part'],
  read: async (lab, { item }) => {
    const { env } = await lab.get<{ env: Record<string, string> }>(`/containers/${item.id}`);
    return { variables: env };
  },
},
```

### beside

For a platform that can start a second container that shares the network and volumes of a running one. Updates use it to copy a database to a new version. `start` gives the address of the new container as the running one sees it, `run` runs a command in it, and `stop` removes it. `plugins/docker/src/beside` is the example.

### setup and installer

`setup` reads and changes the settings of an app, see [Actions and updates](actions-and-updates.md#settings-of-an-app). `installer` plans and installs new apps from the app catalog. `plugins/docker/src/install` is the example.

### history

For a service that keeps its own history. The site uses it for the time before it was there.

```ts part
history: {
  on: ['machine'],
  read: async (lab, { item, field, from, to, step }) => {
    const query = { metric: field, from, to, step };
    return lab.get<[number, number][]>(`/history/${encodeURIComponent(item.id)}`, { query });
  },
},
```

### metrics

Answers queries in the language of the service, such as PromQL. Give `query` with a list of named series.

### notifier

Makes the plugin a channel for messages.

```ts part
reach: ['ntfy.sh'],
notifier: {
  send: async (lab, { title, text, tone, link }) => {
    await lab.post('https://ntfy.sh/', {
      topic: 'my-home',
      title,
      message: text,
      priority: tone === 'bad' ? 5 : 3,
      ...(link ? { click: link } : {}),
    });
  },
},
```

| Part of the message | What |
|---|---|
| `title`, `text`, `tone` | Always there. `tone` is `bad`, `look` or `ok` |
| `link` | The page about it. Missing when the site does not know its own address |
| `id` | The issue it is about. The message that it is over has the same `id` and the tone `ok`, so a service that can edit messages changes the old one |
| `parts` | The single messages, when several are sent as one. `text` has them as lines |
| `urgent` | Sent at once, also during quiet hours |
| `actions` | More links |

When `send` fails, the site tries again after 30 seconds, 3 minutes, 15 minutes and an hour. Then it shows the error at the connection and under "Needs attention". Helpers for colors, lengths and editing are in `plugins/_notify`.

### git

Reads and changes files in repositories, for apps that are managed with git. `plugins/forgejo` is the example.

| Part | What it does |
|---|---|
| `find` | Says which repository an address means, its main branch, and if the key may write (`writes`). `sure` is false when only the path fits |
| `tree`, `read` | Lists and reads files at a branch or commit. A file or branch that does not exist is an `HttpError` 404 |
| `commits`, `diff` | Commits of a folder, and the lines of one commit as a git diff |
| `commit` | Writes several files in one commit. It compares each file with `before` and answers `{ refused: 'changed' }` when it is different, or `{ refused: 'protected' }` when the branch accepts no commits |
| `pulls` | `propose`, `pull`, `merge` and `close`. Leave it out when the service has no pull requests. `name` is the word of the service, such as `merge request` |

Every plugin with `git` passes the same list of tests, `gitList` in `plugins/_git/test/list.ts`.

`lab.repo` has the same calls without `find` and `pulls`, done with the program `git` by the site itself. `plugins/git` is made of it. It only opens the address of the connection, over HTTPS or SSH, with the login of the connection.

### assistant

Makes the plugin a provider of AI models. Most need no code: `plugins/openrouter/plugin.ts`.

### importer

Reads the configuration of another dashboard, and returns links, connections, checks and pages.

### receiver

Gets requests from outside, for services that send webhooks. The address with a secret part is in `lab.inbox`. It answers within 10 seconds, or up to a minute with `wait`.

```ts part
receiver: {
  what: 'Tells when a build ends',
  handle: async (lab, { method, text }) => {
    if (method !== 'POST') return { status: 405 };
    const { build } = JSON.parse(text) as { build: string };
    await lab.keep.set('last', build);
    lab.refresh('builds');
    return { status: 204 };
  },
},
```

## lab

Every function gets `lab` first. It only works during that call.

### About this connection

| Part | What |
|---|---|
| `lab.connection` | `id` and `name`, and the `app` or `machine` it belongs to |
| `lab.config` | The fields of the connection, without secrets |
| `lab.settings` | The settings of the plugin |
| `lab.secret('key')` | A mark that becomes the secret on the way out |
| `lab.signal` | Ends when the call is stopped |
| `lab.inbox` | The address of the receiver |

### HTTP

`get`, `post`, `put`, `patch` and `delete` return JSON, or text when the answer is not JSON. They throw an `HttpError` with `status` and `text` when the service refuses.

```ts lab
const users = await lab.get<{ name: string }[]>('/users', { query: { active: true, page: 1 } });
await lab.post('/users', { name: 'Alex' });
await lab.put('/file.txt', undefined, { body: 'plain text', timeout: '20s' });
await lab.post('/form', undefined, { form: { name: 'Alex' } });
const maybe = await lab.get('/maybe', { ok: [404] });
lab.log(users.length, maybe);
```

`lab.fetch` gives the raw answer, for large files, headers and streams:

```ts lab
const answer = await lab.fetch('/export', { headers: { Accept: 'text/csv' } });
if (!answer.ok) throw new Error(`The export answers ${answer.status}`);
for await (const line of answer.lines()) lab.log(line);
```

`lab.events` reads server-sent events, `lab.socket` opens a websocket, and `lab.upgrade` takes over a connection, as Docker does for terminals.

```ts lab
const socket = await lab.socket('/live');
await socket.send(JSON.stringify({ subscribe: 'state' }));
for await (const message of socket) {
  lab.log(message);
  break;
}
```

### Other protocols

```ts lab
const { code, out } = await lab.ssh.run('uptime', { timeout: '10s' });
await lab.mqtt.publish('home/lamp/set', { state: 'ON' });
const names = await lab.snmp.get(['1.3.6.1.2.1.1.5.0']);
const pipe = await lab.tcp('192.0.2.5:3493');
await pipe.send('LIST UPS\n');
pipe.close();
await lab.udp('192.0.2.255:9', new Uint8Array(102), { replies: 0 });
lab.log(code, out, names);
```

`secure()` of a `lab.tcp` connection switches it to TLS, for protocols with STARTTLS. Read the answer that allows it first, and check that nothing came after it. Secrets inside base64 are filled in too, as sign-in of mail servers needs it.

`lab.ssh` also has `stream`, `shell`, `read` and `write`, `lab.mqtt` has `subscribe`, and `lab.snmp` has `walk`.

### Other things in the lab

| Part | What |
|---|---|
| `lab.items(kind, filter)` | Items of a kind in `provides` or `sees`, from all plugins. `filter` has `app`, `machine` and `can` |
| `lab.run(id, command)`, `lab.stream(id, command)` | A command on a machine, through the plugin that can do that |
| `lab.read(id, path)`, `lab.write(id, path, data)` | Files there |
| `lab.act(action, id, input)` | An action of another plugin. Only inside an action |
| `lab.git.tree`, `lab.git.read` | Files in the repository of an app |

```ts lab
import { machine } from '@labstead/sdk';

for (const { id, name } of await lab.items(machine, { can: 'run' })) {
  const { out } = await lab.run(id, 'cat /proc/loadavg');
  lab.log(name, out);
}
```

This needs `sees: [machine]`, and the permission of the people who use the plugin.

### During the work

| Part | What |
|---|---|
| `lab.publish({ kind: items })` | New lists, from `watch` |
| `lab.refresh('collector')` | Reads again. Without a name, everything |
| `lab.step(text, percent)` | The current step of an action |
| `lab.note(text)` | A result to show with the action |
| `lab.print(text, 'warn')` | Lines for the log of the task. The level can be left out, see [Show what happens](actions-and-updates.md#show-what-happens) |
| `lab.sleep('2s')` | Waits |
| `lab.log(...)` | The log of the server. In `pnpm dev` it is always shown |
| `lab.keep` | Remembers values, see [Limits](limits.md#what-stays) |

### Helpers

```ts lab
const config = await lab.yaml.parse<{ name: string }>('name: Alex # owner');
const edited = await lab.yaml.edit('name: Alex # owner\n', [{ path: ['name'], value: 'Sam' }]);
const text = await lab.yaml.write({ name: 'Alex' });
const sum = await lab.hash('sha256', 'text', { key: 'key', as: 'hex' });
lab.log(config.name, edited, text, sum);
```

`lab.yaml.edit` changes single values. Comments, order, quotes and blank lines stay. A path can pick an entry of a list by a value in it: `['services', { name: 'web' }, 'image']`.

### Logins that are not HTTP

Some protocols never send a password, they prove it with a hash. The plugin does not see the password, so the site calculates the first step:

```ts lab
const salt = new Uint8Array([1, 2, 3, 4]);
const salted = await lab.hash('sha256', lab.secret('password'), { salt, rounds: 4096, as: 'base64' });
const proof = await lab.hash('sha256', new Uint8Array([5, 6]), { key: new Uint8Array([7, 8]) });
const size = await lab.secretSize('password');
lab.log(salted.length, proof, size);
```

With `rounds` it is PBKDF2. Text and key can be bytes. `secretSize` is the number of bytes of a secret, for protocols that send the length first. It is 0 when an optional secret was left empty. `plugins/_database` has the logins of PostgreSQL, MySQL and MongoDB.

## Errors

What `lab` throws has a `code`. The site turns it into a clear text, so mostly there is nothing to do.

| Code | Means |
|---|---|
| `name`, `refused`, `connect`, `timeout` | The service cannot be reached |
| `certificate`, `changed` | Its certificate is not trusted, or another one than before |
| `login` | Wrong key or password |
| `denied` | The key may not do this |
| `missing` | Not found |
| `blocked` | The host is not in `reach` |
| `limit`, `large` | Too many requests, or too much data |
| `service`, `answer`, `input` | The service fails, answers something strange, or refuses what it got |
| `stopped` | The call was stopped |

```ts lab
import { HttpError } from '@labstead/sdk';

const details = await lab.get('/details').catch((error: unknown) => {
  if (error instanceof HttpError && error.code === 'missing') return undefined;
  throw error;
});
lab.log(details);
```

Only catch what is expected. An error that is hidden looks like a service without data.

## Calculations

`@labstead/sdk` also has the calculations of the site, such as `share`, `growth` and `increase`. They are in `packages/sdk/src/derive.ts`.
