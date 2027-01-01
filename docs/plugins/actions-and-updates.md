# Actions and updates

## Usual actions

Every kind knows its usual actions: an `app` can restart, a `light` can be set. They have a name, an icon, a permission, a question and texts already. A plugin only says how:

```ts part
provides: { app, part },
actions: {
  restart: {
    on: ['app', 'part'],
    run: async (lab, { item }) => {
      await lab.post(`/containers/${encodeURIComponent(item.id)}/restart`);
      lab.refresh('apps');
    },
  },
},
```

`on` is one kind, or a list. `item` is the item that was clicked, with `item.kind`. All usual actions are in the [list of kinds](kinds.md#all-kinds).

`lab.refresh('apps')` reads again right away, so the new state shows at once.

## Own actions

An action that no kind knows needs a name and a permission:

```ts part
provides: { adblock },
actions: {
  flush: {
    name: 'Clear cache',
    icon: 'broom',
    on: 'adblock',
    permission: 'devices',
    what: 'Removes all remembered answers.',
    busy: 'Clearing…',
    done: 'Cleared',
    run: (lab) => lab.post('/api/cache/flush'),
  },
},
```

| Part | What |
|---|---|
| `name` | A verb and its object |
| `permission` | Who may do it, see below |
| `rule` | `allow`, `ask` or `block` at the start. Usually left out |
| `when` | Only offered when a field has one of these values, such as `{ state: ['stopped'] }` |
| `input` | Fields to fill in. They arrive in `input` |
| `confirm` | The question before it starts. `{name}` is the name of the item |
| `busy`, `done` | What the button says |
| `timeout` | Longer than 2 minutes, up to 6 hours |

Pick the permission for what really happens: `devices` for lights and ad blocking, `restart` for apps, `jobs` for tasks, `requests` for media, `change` for settings, `machines` for power, `delete` for things that are gone afterwards, `shell` for commands. `updates`, `install`, `alerts` and `secrets` explain themselves.

`change`, `install`, `updates`, `machines`, `delete`, `shell` and `secrets` ask first. People can change that for each plugin. The stricter of the two wins: the rule of the plugin, or the level of the person. The assistant and agents go through the same check.

## Longer work

An action is a task with steps. It shows on the site, can be stopped, and ends up in the log.

```ts lab
lab.step('Downloading…', 0);
const { job } = await lab.post<{ job: string }>('/api/scan');
for (;;) {
  const { progress, done } = await lab.get<{ progress: number; done: boolean }>(`/api/jobs/${job}`);
  if (done) break;
  lab.step('Scanning…', progress);
  await lab.sleep('2s');
}
lab.note('No problems found');
```

### Show what happens

`lab.print` adds lines to the log of the task. People open it under the steps, while it runs and later in the history.

```ts lab
lab.step('Installing…');
for await (const chunk of lab.ssh.stream('apt-get -y upgrade', { root: true })) {
  if ('out' in chunk) lab.print(chunk.out);
  else if ('err' in chunk) lab.print(chunk.err, 'warn');
}
```

- Give it the real output of the service, and never a line that you made up. Without lines there is no log.
- One call is one line or several. Call it with whole lines, and as often as you like: the site gets them in batches.
- The step that runs is shown between the lines.
- Warnings and errors are recognised. Add `'warn'` or `'error'` when you know better.
- Colors are removed, and a progress bar becomes one line. Leave lines out that only count, such as 200 lines for one download.
- Passwords, tokens and the secrets of the connection are taken out. Do not print them anyway.
- The first 1,000 and the last 4,000 lines are kept, for 30 days, or 90 when it failed.
- It does nothing outside a task, for example in `collect`.

Throw an error when it did not work. Its text is what people read, so write `throw new Error('The disk is asleep')` and not a code.

## Items that cannot do everything

A rented server cannot be rebooted with a read-only key. Give the item `cannot`:

```ts part
collect: {
  machines: {
    every: '30s',
    gives: ['machine'],
    run: async (lab) => {
      const { name, readOnly } = await lab.get<{ name: string; readOnly: boolean }>('/status');
      return {
        machine: { id: 'server', name, state: 'online', type: 'virtual', ...(readOnly ? { cannot: ['reboot'] } : {}) },
      };
    },
  },
},
```

When the key of the whole connection is the reason, `test` can answer `cannot` too.

## Updates

The site looks for new versions of containers and charts itself, and decides when to install them. A plugin has two parts in that.

**Tell about updates** that only the service knows, such as its own new version or packages of a machine. Give items of the kind `update`:

```ts part
collect: {
  updates: {
    every: '6h',
    gives: ['update'],
    run: async (lab) => {
      const { installed, latest } = await lab.get<{ installed: string; latest: string }>('/api/version');
      if (installed === latest) return { update: [] };
      return {
        update: {
          id: 'service',
          name: 'My service',
          state: 'ready',
          type: 'appliance',
          installed,
          available: latest,
        },
      };
    },
  },
},
```

**Install them** with `updates`. `on` names what it can update:

```ts part
updates: {
  on: ['app'],
  install: async (lab, { update }) => {
    lab.step('Installing…');
    await lab.post('/api/update', { version: update.name });
  },
  undo: async (lab) => lab.post('/api/update/undo'),
},
```

`undo` is optional. Leave it out when the old version cannot come back.

## Settings of an app

A plugin that runs apps can let people change memory, variables, exposure and so on. A change is planned first. The site shows the difference in the file, and writes it after a click: directly, as a commit, or as a pull request.

```ts part
setup: {
  on: ['app'],
  read: async (lab, { item }) => {
    const file = `/stacks/${item.id}.yaml`;
    return { setup: { memory: 512 * 1024 ** 2 }, restarts: ['memory'], file: { path: file } };
  },
  plan: async (lab, { item, change }) => {
    const path = `/stacks/${item.id}.yaml`;
    const before = await lab.fetch(path).then((answer) => answer.text());
    const after = await lab.yaml.edit(before, [
      { path: ['services', item.id, 'mem_limit'], value: change.memory ?? null },
    ]);
    return { files: [{ path, before, after }] };
  },
  apply: async (lab, { files }) => {
    for (const { path, after } of files) await lab.put(path, undefined, { body: after });
  },
},
```

`lab.yaml.edit` keeps comments, order and blank lines. `plugins/docker` and `plugins/kubernetes` are the complete examples.

## Everything else a plugin can offer

Logs, a terminal, files, commands, history, messages and git work the same way: a part with `on` and functions. The site asks who can do something for an item, and never names a product. They are all in the [reference](reference.md#abilities).
