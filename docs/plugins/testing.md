# Testing

There are three ways to see if a plugin works. Use all of them.

| Way | Answers |
|---|---|
| `pnpm plugin try` | Does it work with the real service? |
| Tests with recorded answers | Does it still work after a change, on any computer? |
| The mock homelab | Does it work together with everything else? |

## Try

`try` is explained in [Tools](tools.md#try-it-against-a-real-service). Keep it open with `--watch` while writing.

Use a service that may break. Most can be started in a container in a minute.

## Recorded answers

Save what the real service answers, and use it in tests:

```sh
pnpm plugin try my-service --field address=http://192.0.2.10 --field 'key=$KEY' \
  --record plugins/my-service/test/fixtures/v2.json --hide morticia
```

Keys, addresses, names of machines and people, and serial numbers are replaced by made-up ones. The same value always gets the same replacement, so links between answers keep working. `--hide` replaces another word. **Read the file before it is committed.** The tool cannot know every private word, such as titles of movies or names of rooms.

Answers that are already recorded are not recorded again by themselves. Record a new file when the service has a new version, and keep the old one: then both are tested.

```ts test
import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { describe, expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10', key: 'test' };

describe.each(['v1', 'v2'])('%s', async (version) => {
  const answers = await fixture(new URL(`fixtures/${version}.json`, import.meta.url));

  test('shows apps', async () => {
    await using plugin = await openPlugin(folder, { answers, fields });
    const { app = [] } = await plugin.collect();
    expect(app.length).toBeGreaterThan(0);
  });

  test('says that the key is wrong', async () => {
    await using plugin = await openPlugin(folder, { answers, fields });
    plugin.break(reply(401));
    await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  });
});
```

`await using` closes the box at the end of the test. The test runs in the real box with the real limits. Only the network is replaced.

`collect` fails when a value does not fit its kind, so a test without any `expect` already finds a lot.

### Helpers

| Helper | Use |
|---|---|
| `plugin.collect('apps')` | Runs collectors, all when no name is given |
| `plugin.test()` | The connection test |
| `plugin.act('restart', 'jellyfin', input)` | An action. Write `part:jellyfin` when it works on several kinds |
| `plugin.ask('copies', 'photos')` | A question |
| `plugin.lines('app', 'jellyfin')` | Logs |
| `plugin.call('setup.plan', { item, change })` | Any other function |
| `plugin.sent`, `plugin.changes` | All requests, or only the ones that change something |
| `plugin.answer('GET /status', value)` | Another answer from now on |
| `plugin.break('timeout')` | Every request fails. Also `refused`, `certificate`, `login`, and a `reply` |
| `plugin.published`, `plugin.logs` | What `lab.publish` and `lab.log` gave |

Answers can also be written by hand:

```ts test
import { chunks, openPlugin, reply, series } from '@labstead/kit/test';

export const open = () =>
  openPlugin(new URL('..', import.meta.url), {
    answers: {
      'GET /status': { version: '1.0' },
      'GET /apps?page=2': [],
      'GET /old': reply(404, 'Not here'),
      'GET /log?follow=true': chunks('one\n', 'two\n'),
      'GET /job': series({ done: false }, { done: true }),
      'POST /restart': {},
    },
  });
```

`series` gives another answer each time, and the last one stays. `chunks` is a stream.

For a plugin that runs commands on other machines, `seen` gives the machines and `run` answers the commands:

```ts test
import { openPlugin } from '@labstead/kit/test';

export const openWithMachine = () =>
  openPlugin(new URL('..', import.meta.url), {
    seen: { machine: [{ kind: 'machine', id: 'nas', name: 'nas', state: 'online', type: 'physical', from: [] }] },
    run: (target, command, { input }) => ({ code: 0, out: `${target} got ${command} ${input ?? ''}`, err: '' }),
  });
```

### What to test

- Every collector with real answers.
- Every action: which request was sent.
- A wrong key, no answer in time, and an answer that is not complete.
- The oldest version of the service that should work.

Run them with `vitest`:

```sh
pnpm exec vitest run plugins/my-service
```

## The mock homelab

`lab/` starts a homelab in containers: a Docker host with 25 apps, K3s, Kubernetes, Proxmox and machines with many kinds of Linux. It needs Linux, Docker and a few GB of memory. [lab/README.md](../../lab/README.md) tells how.

## The demo

`pnpm dev --demo` starts the site with two made-up homes. It is useful to see how a widget looks with a lot of data. `plugins/demo` gives every shared kind, so it is also a place to look up how a field is meant.

## By hand

Turn the plugin on in `pnpm dev` and look at it. Stop the service for a minute, enter a wrong key, and start the service again. The site should say what is wrong, and recover without help.
