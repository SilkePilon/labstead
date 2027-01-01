# Write a first plugin

This page goes from nothing to a working widget in about ten minutes. First as one YAML file, then with code. The service is [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/), because it is small, needs no key and answers with plain JSON.

Needed: Node 24 or newer, pnpm, Docker, and a copy of this repository.

```sh
pnpm install
```

## Start the service

```sh
docker run -d --name my-alertmanager -p 127.0.0.1:9093:9093 \
  quay.io/prometheus/alertmanager:v0.31.1 \
  --config.file=/etc/alertmanager/alertmanager.yml --cluster.listen-address=
```

Send it two alerts, so there is something to see:

```sh
curl -H 'Content-Type: application/json' http://127.0.0.1:9093/api/v2/alerts -d '[
  { "labels": { "alertname": "Pool is cold", "severity": "warning" },
    "annotations": { "summary": "The water is 14 degrees" },
    "startsAt": "2027-01-01T08:00:00Z", "endsAt": "2099-01-01T00:00:00Z" },
  { "labels": { "alertname": "Gate is open", "severity": "critical" },
    "annotations": { "summary": "Nobody closed it" },
    "startsAt": "2027-01-01T08:00:00Z", "endsAt": "2099-01-01T00:00:00Z" }
]'
```

Look at what the service answers. A plugin is mostly about turning this into items:

```sh
curl http://127.0.0.1:9093/api/v2/alerts
```

```json
[
  {
    "annotations": { "summary": "The water is 14 degrees" },
    "endsAt": "2099-01-01T00:00:00.000Z",
    "fingerprint": "04f5e6301544379d",
    "startsAt": "2027-01-01T08:00:00.000Z",
    "status": { "inhibitedBy": [], "mutedBy": [], "silencedBy": [], "state": "active" },
    "labels": { "alertname": "Pool is cold", "severity": "warning" }
  }
]
```

## As one file

```sh
pnpm plugin new my-alerts --name "My alerts" --file
```

This makes `plugins/my-alerts/` with an example. Replace `plugin.yaml` with this:

```yaml file=plugin.yaml
id: my-alerts
name: My alerts
what: Open alerts
about: Shows the open alerts of Alertmanager.
group: Metrics
logo: prometheus

connect:
  fields:
    address: { type: address, label: Address, example: "http://192.0.2.10:9093" }
  test:
    get: /api/v2/status
    version: .versionInfo.version

collect:
  alerts:
    every: 15s
    get: /api/v2/alerts
    items:
      issue:
        from: .
        where: .status.state != suppressed
        id: .fingerprint
        name: .labels.alertname
        level: .labels.severity | map critical=bad else=look
        why: .annotations.summary
        since: .startsAt

widgets:
  - id: open
    what: Open alerts, the oldest first
    title: Open alerts
    reads: issue.since
    shows: [number, list]
    size: medium
```

What it says:

- `connect` asks for an address. `test` runs before the connection is saved.
- `collect` asks for the alerts every 15 seconds.
- `issue` is one of the [shared kinds](kinds.md#issue): an open alert of another service.
- `from: .` makes one item for each entry of the answer. A text that starts with a dot is a place in that entry.
- `widgets` adds a widget. Reading a time shows how long ago it was. Without this widget, the alerts would still show in **Needs attention**, because that widget reads every `issue`.

Run it:

```sh
pnpm plugin try my-alerts --field address=http://127.0.0.1:9093
```

```text
Connected  0.31.1
alerts  2 issue  5 ms
  04f5e6301544379d             Pool is cold                 why 'The water is 14 degrees'  since 1798790400000
  6f50ddc3ce3fb7e3             Gate is open                 why 'Nobody closed it'  since 1798790400000
```

Add `--watch` to run it again every time the file is saved. `--full` shows every field.

## See it on the site

```sh
pnpm dev
```

The command prints the address of the site. Make an account the first time.

**This site is real.** When Docker runs on this computer, it connects to it by itself. Use the sealed demo with `pnpm dev --demo` to only look around. Plugins cannot be connected there.

1. Open **Account and settings**, the last button at the bottom, then **Plugins**.
2. Open **My alerts** under **Available**, and turn it on with the switch.
3. Enter `http://127.0.0.1:9093` under **Settings** and connect.
4. Choose **Open alerts** under **Widgets**. That puts it on the page.

The plugin is read again when the file is saved. The site does not have to restart.

## With code

One file can read and rename. Code is needed when one request depends on another, or when an action needs more than one. Here: muting an alert takes its labels, and the time until which it is muted is in another list.

Delete `plugin.yaml` and make `plugin.ts` in the same folder:

```ts file=plugin.ts
import { definePlugin, issue } from '@labstead/sdk';

interface Alert {
  fingerprint: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;
  status: { silencedBy: string[] };
}
interface Silence {
  id: string;
  endsAt: string;
}
const YEAR = 365 * 24 * 3600 * 1000;

export default definePlugin({
  id: 'my-alerts',
  name: 'My alerts',
  what: 'Open alerts',
  about: 'Shows the open alerts of Alertmanager, and mutes them.',
  group: 'Metrics',
  logo: 'prometheus',
  provides: { issue },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9093' } },
    test: async (lab) => {
      const { versionInfo } = await lab.get<{ versionInfo: { version: string } }>('/api/v2/status');
      return { version: versionInfo.version };
    },
  },
  collect: {
    alerts: {
      every: '15s',
      run: async (lab) => {
        const [alerts, silences] = await Promise.all([
          lab.get<Alert[]>('/api/v2/alerts'),
          lab.get<Silence[]>('/api/v2/silences'),
        ]);
        const ends = new Map(silences.map(({ id, endsAt }) => [id, Date.parse(endsAt)]));
        return {
          issue: alerts.map(({ fingerprint, labels, annotations, startsAt, status }) => {
            const muted = status.silencedBy.map((id) => ends.get(id) ?? 0);
            return {
              id: fingerprint,
              name: labels.alertname ?? fingerprint,
              level: labels.severity === 'critical' ? 'bad' : 'look',
              why: annotations.summary,
              since: Date.parse(startsAt),
              ...(muted.length > 0 ? { mutedUntil: Math.max(...muted) } : {}),
            };
          }),
        };
      },
    },
  },
  actions: {
    mute: {
      on: 'issue',
      run: async (lab, { item, input }) => {
        const alerts = await lab.get<Alert[]>('/api/v2/alerts');
        const alert = alerts.find(({ fingerprint }) => fingerprint === item.id);
        if (!alert) throw new Error(`${item.name} is not open any more`);
        const now = Date.now();
        await lab.post('/api/v2/silences', {
          matchers: Object.entries(alert.labels).map(([name, value]) => ({ name, value, isRegex: false })),
          startsAt: new Date(now).toISOString(),
          endsAt: new Date(now + (input.time ?? YEAR)).toISOString(),
          createdBy: 'Labstead',
          comment: 'Muted on the site',
        });
        lab.refresh('alerts');
      },
    },
    unmute: {
      on: 'issue',
      run: async (lab, { item }) => {
        const alerts = await lab.get<Alert[]>('/api/v2/alerts');
        const ids = alerts.find(({ fingerprint }) => fingerprint === item.id)?.status.silencedBy ?? [];
        for (const id of ids) await lab.delete(`/api/v2/silence/${id}`);
        lab.refresh('alerts');
      },
    },
  },
  widgets: [
    {
      id: 'open',
      what: 'Open alerts, the oldest first',
      title: 'Open alerts',
      reads: 'issue.since',
      shows: ['number', 'list'],
      filter: 'mutedUntil is empty',
      size: 'medium',
    },
  ],
});
```

`mute` and `unmute` have no name, icon or permission here. They are usual actions of an `issue`, so the kind already says all that. See [Actions and updates](actions-and-updates.md).

Mute the cold pool for an hour. The id is in the first column of `try`:

```sh
pnpm plugin try my-alerts --field address=http://127.0.0.1:9093 --action "mute:Pool is cold" --input time=3600000
```

An action takes the id of an item or its name. The list that follows shows the alert with `mutedUntil` when `--full` is added.

## Test it

Save the real answers once:

```sh
pnpm plugin try my-alerts --field address=http://127.0.0.1:9093 \
  --record plugins/my-alerts/test/fixtures/alertmanager.json
```

Then replace the README, and write `test/plugin.test.ts`:

```ts test file=test/plugin.test.ts
import { fixture, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const answers = await fixture(new URL('fixtures/alertmanager.json', import.meta.url));
const fields = { address: 'http://192.0.2.10:9093' };

test('shows open alerts', async () => {
  await using plugin = await openPlugin(folder, { answers, fields });
  const { issue = [] } = await plugin.collect();
  expect(issue.map(({ name, level }) => [name, level])).toContainEqual(['Gate is open', 'bad']);
});

test('mutes an alert by its labels', async () => {
  await using plugin = await openPlugin(folder, {
    answers: { ...answers, 'POST /api/v2/silences': { silenceID: 'one' } },
    fields,
  });
  await plugin.collect();
  await plugin.act('mute', 'Gate is open', { time: 60_000 });
  const [sent] = plugin.changes;
  expect(sent).toMatchObject({ method: 'POST', path: '/api/v2/silences' });
  expect(sent?.body).toMatchObject({
    matchers: expect.arrayContaining([{ name: 'alertname', value: 'Gate is open', isRegex: false }]),
  });
});

test('says that the service is not there', async () => {
  await using plugin = await openPlugin(folder, { answers, fields });
  plugin.break(reply(503));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'service' });
});
```

```sh
pnpm exec vitest run plugins/my-alerts
pnpm plugin check my-alerts
```

`check` tells what is still missing before a plugin can get in the catalog.

## Clean up

```sh
docker rm -f my-alertmanager
rm -r plugins/my-alerts
```

Restart `pnpm dev` after removing the folder.

## Next

- [Kinds](kinds.md): what else a plugin can show
- [Connecting](connect.md): keys, sign-in and finding a service by itself
- [Testing](testing.md): more about fixtures
- [Publishing](publishing.md): share it, or use it without this repository
