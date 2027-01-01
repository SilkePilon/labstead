# Kinds

A kind describes one sort of thing: an app, a machine, a stream. A plugin gives items of a kind, and the site knows the rest. It can show them in widgets and windows, keep their history, search them, warn about them and tell the assistant about them.

Use a shared kind when there is one. Then the widgets that exist already work with the plugin.

```ts part
collect: {
  streams: {
    every: '10s',
    gives: ['stream'],
    run: async (lab) => {
      const sessions = await lab.get<{ id: string; title: string; user: string; seconds: number }[]>('/sessions');
      return {
        stream: sessions.map(({ id, title, user, seconds }) => ({
          id,
          name: title,
          user,
          position: seconds * 1000,
        })),
      };
    },
  },
},
```

## Every item

| Field | Needed | What |
|---|---|---|
| `id` | Yes | The id of the service. It has to stay the same, because history belongs to it |
| `name` | Yes | What people call it |
| `link` | | Address of its page in the service |
| `logo` | | Name of a logo, such as `jellyfin` |
| `app` | | Id of the app it belongs to, as the same plugin calls it |
| `machine` | | Id of the machine it runs on |
| `cannot` | | Actions and abilities that do not work for this item, for example `['restart', 'logs']` |

Leave a field out when the service does not know the value. [Values of fields](fields.md) tells which unit every type has.

A `ref` holds the id of another item, as the plugin that gives it calls it. The site finds the thing behind it.

## Things that several plugins see

A machine can be known to Proxmox, Docker and Tailscale at the same time. The site joins them into one. It looks at fields such as `macs` or `addresses`, named with each kind below. Fill them in when the service knows them.

When two plugins give the same field, the one with the highest `rank` wins. Without a rank, all are equal.

```ts part
rank: { machine: 20 },
```

### Exposure of an address

`reach` of a [route](#route) says who can open an address. A wrong "Local only" is worse than no answer, so leave it out unless something proves it. `reachOf({ host, entries, tunnelled })` from the SDK does that:

| Answer | Proof |
| --- | --- |
| `public` | A tunnel to the internet, or an entry with a public address |
| `private` | A name or address of a network such as Tailscale |
| `local` | A name that only exists at home, such as `photos.lan`, or a private address |
| Left out | Everything else. A real domain name that leads to a private address at home can still have a tunnel |

The site adds its own proof to the routes of every plugin. It opens the address itself, and when it reaches a public address, the route is public. When several plugins know the same address, the widest proven answer counts.

## An own kind

Make one when nothing below fits. It gets the same for free: history for fields with `history`, search, a window, alerts and tools for the assistant.

```ts
import { bytes, count, defineKind, definePlugin, state } from '@labstead/sdk';

const queue = defineKind({
  id: 'queue',
  name: 'Queue',
  plural: 'Queues',
  what: 'Messages that wait for a program',
  icon: 'layers',
  group: 'Apps',
  state: 'state',
  facts: ['waiting', 'size'],
  fields: {
    state: state({ running: ['Running', 'ok'], stuck: ['Stuck', 'bad'] }),
    waiting: count({ history: true, label: 'Waiting messages' }),
    size: bytes({ optional: true, history: true }),
  },
  watch: {
    stuck: { field: 'state', is: ['stuck'], for: '5m', title: '{name} is stuck', tone: 'bad', fix: 'clear' },
  },
  actions: {
    clear: { name: 'Clear queue', icon: 'broom', permission: 'delete', confirm: 'Clear {name}?', busy: 'Clearing…', done: 'Cleared' },
  },
});

export default definePlugin({
  id: 'my-queue',
  name: 'My queue',
  what: 'Waiting messages',
  about: 'Shows how many messages wait in every queue.',
  group: 'Databases',
  icon: 'layers',
  provides: { queue },
  connect: { fields: { address: { type: 'address' } }, test: async (lab) => lab.get('/health') },
  collect: {
    queues: {
      every: '30s',
      run: async (lab) => {
        const list = await lab.get<{ name: string; messages: number; consumers: number }[]>('/queues');
        return {
          queue: list.map(({ name, messages, consumers }) => ({
            id: name,
            name,
            state: messages > 0 && consumers === 0 ? 'stuck' : 'running',
            waiting: messages,
          })),
        };
      },
    },
  },
  actions: {
    clear: { on: 'queue', run: (lab, { item }) => lab.delete(`/queues/${encodeURIComponent(item.id)}/messages`) },
  },
});
```

Options of a field:

| Option | What it does |
|---|---|
| `optional` | The value may be missing |
| `history` | Keeps the past of a number |
| `counter` | The number only rises, such as requests since the start. The site shows the growth |
| `of` | This number is a part of another field, such as used of size |
| `wins` | `first` or `last`: which choice counts when several plugins know the same thing |
| `better` | `high` or `low`, when more is not simply neutral |
| `hidden` | Not shown, only used to join things |
| `label`, `what`, `unit`, `example` | Texts |

Types that hold a value: `text`, `number`, `count`, `percent`, `bytes`, `rate`, `duration`, `temperature`, `power`, `energy`, `money`, `time`, `flag`, `link`, `address`, `logo`, `version`, `state`, `choice`, `ref` and `rows`. Lists: `texts`, `choices`, `addresses` and `refs`.

<!-- Everything below this line is made by "pnpm docs:kinds" -->

## All kinds

| Group | Kinds |
| --- | --- |
| General | [`check`](#check), [`event`](#event), [`issue`](#issue), [`job`](#job), [`logError`](#logerror), [`quota`](#quota), [`update`](#update) |
| Apps | [`app`](#app), [`database`](#database), [`stat`](#stat), [`workflow`](#workflow) |
| Media | [`download`](#download), [`missing`](#missing), [`release`](#release), [`request`](#request), [`stream`](#stream) |
| Sites | [`post`](#post), [`route`](#route), [`site`](#site) |
| Machines | [`machine`](#machine), [`part`](#part), [`platform`](#platform), [`ups`](#ups) |
| Storage | [`disk`](#disk), [`folder`](#folder), [`pool`](#pool), [`syncFolder`](#syncfolder), [`unused`](#unused), [`volume`](#volume) |
| Network | [`adblock`](#adblock), [`certificate`](#certificate), [`device`](#device), [`guard`](#guard), [`internet`](#internet), [`signIn`](#signin), [`threat`](#threat), [`tunnel`](#tunnel), [`vpn`](#vpn) |
| Home | [`camera`](#camera), [`grid`](#grid), [`light`](#light), [`powerMeter`](#powermeter), [`printer`](#printer), [`scene`](#scene), [`sensor`](#sensor), [`todo`](#todo) |
| Git | [`agent`](#agent), [`build`](#build), [`change`](#change), [`gitops`](#gitops), [`pullRequest`](#pullrequest), [`repo`](#repo) |

## General

### check

A test that asks every minute or so if something answers.

Shown first: Response time, Uptime.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). Stopped is for a paused check. |
| `since` | `time` |  |  |  |
| `up` | `number` | Yes | Yes | 100 when it answers, 0 when not. In %. |
| `responseTime` | `duration` |  | Yes |  |
| `checkedAt` | `time` |  |  |  |
| `createdAt` | `time` |  |  |  |
| `type` | `choice` |  |  | One of `http`, `tcp`, `ping`, `dns`, `other`. |
| `target` | `address` |  |  |  |
| `problem` | `text` |  |  | For example `HTTP 502`. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `run` | Check now | `jobs` |  |  |
| `pause` | Pause | `alerts` |  |  |
| `resume` | Resume | `alerts` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is down | `state` is `down` for 2m | broken |  |

### event

Something that happened, such as a restart or an outage.

Shown first: At, Reason.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `at` | `time` | Yes |  |  |
| `endedAt` | `time` |  |  |  |
| `type` | `choice` | Yes |  | One of `restart`, `crash`, `outage`, `start`, `stop`, `reboot`, `maintenance`, `other`. |
| `reason` | `text` |  |  | For example `Out of memory`. |
| `level` | `choice` |  |  | One of `info`, `look`, `bad`. |

### issue

An open alert of another service that belongs in Needs attention.

Shown first: Why, Since.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `level` | `choice` | Yes |  | One of `look`, `bad`. |
| `why` | `text` |  |  |  |
| `since` | `time` | Yes |  |  |
| `count` | `count` |  |  |  |
| `mutedUntil` | `time` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `mute` | Mute | `alerts` | `time` (duration, optional) |  |
| `unmute` | Unmute | `alerts` |  |  |
| `resolve` | Resolve | `alerts` |  |  |

### job

A task that runs on a schedule.

Shown first: Next at, Last at.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken). Running now, else the result of the last run. Scheduled when it never ran. |
| `enabled` | `flag` | Yes |  |  |
| `every` | `duration` |  |  | Time between two runs. |
| `schedule` | `text` |  |  | Cron rule, when the schedule is not a fixed time. For example `0 4 * * 0`. |
| `nextAt` | `time` |  |  |  |
| `lastAt` | `time` |  |  |  |
| `took` | `duration` |  |  |  |
| `problem` | `text` |  |  | For example `Folder not mounted`. |
| `waiting` | `count` |  | Yes | Tasks that wait, when the job is a queue. |
| `active` | `count` |  |  | Tasks that run now, when the job is a queue. |
| `failures` | `count` |  |  | Tasks that failed, when the job is a queue. |
| `runs` | `rows` |  |  | Rows with `at` (time), `result` (choice), `took` (duration, optional). |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `run` | Run now | `jobs` |  |  |
| `stop` | Stop | `jobs` |  |  |
| `enable` | Enable | `jobs` |  |  |
| `disable` | Disable | `jobs` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} failed | `state` is `failed` | needs attention | `run` |

### logError

Identical error lines in the logs, grouped into one.

Shown first: Times, Last at. Only for people with the permission `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `count` | `count` | Yes | Yes | Only rises. |
| `level` | `choice` | Yes |  | One of `warn`, `error`. |
| `firstAt` | `time` | Yes |  |  |
| `lastAt` | `time` | Yes |  |  |
| `sample` | `text` |  |  | One complete line. |

### quota

A limit of a plan or service that fills up and starts again.

Shown first: Used, Resets at.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `used` | `percent` | Yes | Yes |  |
| `plan` | `text` |  |  |  |
| `period` | `duration` |  |  | Time after which the limit starts again. |
| `resetsAt` | `time` |  |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Limit of {name} | `used` is above 80% | needs attention |  |

### update

A newer version of an app, chart, package list, firmware, platform or appliance.

Shown first: Available, Released at.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `review` (needs attention), `ready` (fine), `scheduled` (off), `installing` (busy), `installed` (fine), `failed` (broken), `rollingBack` (busy), `rolledBack` (off), `blocked` (broken), `skipped` (off). A plugin reports scheduled. The site decides if a review is required. |
| `type` | `choice` | Yes |  | One of `app`, `chart`, `packages`, `firmware`, `platform`, `appliance`. |
| `installed` | `version` | Yes |  |  |
| `available` | `version` | Yes |  |  |
| `size` | `choice` |  |  | One of `major`, `minor`, `patch`, `build`, `packages`. |
| `source` | `text` |  |  | Image, chart repository or release channel. |
| `tracking` | `choice` |  |  | One of `version`, `digest`, `channel`. |
| `releasedAt` | `time` |  |  |  |
| `checkedAt` | `time` |  |  |  |
| `part` | `ref` |  |  | Id of `part`. The container to update, when the app has several. |
| `platform` | `ref` |  |  | Id of `platform`. |
| `machines` | `refs` |  |  | Ids of `machine`. All machines this update is for. |
| `affects` | `refs` |  |  | Ids of `app`. Apps that stop during the install. |
| `needs` | `choices` |  |  | Any of `outage`, `build`, `git`, `breaking`, `rights`, `sessions`, `config`, `files`, `data`, `retired`, `oneway`, `reboot`, `security`, `restart`. |
| `checks` | `rows` |  |  | Rows with `name` (text), `value` (text), `note` (text, optional), `result` (choice, optional). |
| `notes` | `text` |  |  |  |
| `notesLink` | `link` |  |  |  |
| `packages` | `rows` |  |  | Rows with `name` (text), `installed` (version, optional), `available` (version), `security` (flag, optional). |
| `fixes` | `count` |  |  |  |
| `severity` | `choice` |  |  | One of `low`, `medium`, `high`, `critical`. |
| `download` | `bytes` |  |  |  |
| `downtime` | `duration` |  |  | Measured after the install, expected before it. |
| `undo` | `flag` |  |  | False when the old version cannot be put back. |
| `after` | `ref` |  |  | Id of `update`. The update that has to be installed first. |
| `file` | `text` |  |  | Path of the file with the version. |
| `repo` | `link` |  |  |  |
| `problem` | `text` |  |  | Why it is blocked or failed. |
| `progress` | `percent` |  |  |  |
| `plannedAt` | `time` |  |  |  |
| `startedAt` | `time` |  |  |  |
| `installedAt` | `time` |  |  |  |
| `automatic` | `flag` |  |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} {available} | `state` is `review` | needs attention |  |
| Update of {name} failed | `state` is `failed` | broken |  |

## Apps

### app

One app as people know it, with all its containers or pods together.

Shown first: CPU, Memory, Version. Joined with the same thing from other plugins by `addresses`, `hosts`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). Stopped is for an app that was stopped on purpose. |
| `since` | `time` |  |  | Moment of the last state change. |
| `problem` | `text` |  |  | For example `Out of memory`. |
| `about` | `text` |  |  | For example `Photos and videos`. |
| `category` | `text` |  |  | For example `Media`. |
| `version` | `version` |  |  |  |
| `image` | `text` |  |  | Image of the main part, without the tag. |
| `cpu` | `number` |  | Yes | Part of `cpuLimit`. In cores. |
| `cpuLimit` | `number` |  |  | In cores. |
| `memory` | `bytes` |  | Yes | Part of `memoryLimit`. |
| `memoryLimit` | `bytes` |  |  |  |
| `memoryReserved` | `bytes` |  |  | Memory that is kept free for this app. |
| `restarts` | `count` |  | Yes | Only rises. |
| `replicas` | `count` |  |  | Wanted number of copies. |
| `ready` | `count` |  |  | Part of `replicas`. |
| `machines` | `refs` |  |  | Ids of `machine`. |
| `platform` | `ref` |  |  | Id of `platform`. |
| `origin` | `choice` |  |  | One of `compose`, `workload`, `chart`, `container`, `machine`, `service`, `link`. How the app was installed. Link is an app that is only known by its address. |
| `chart` | `text` |  |  | Name of the chart it was installed from. |
| `chartSource` | `text` |  |  | Address of the chart repository, with https:// or oci://. For example `oci://registry.example.com/charts`. |
| `chartVersion` | `version` |  |  |  |
| `space` | `text` |  |  |  |
| `file` | `text` |  |  | Path of the file that defines the app. |
| `repo` | `link` |  |  |  |
| `repoPath` | `text` |  |  |  |
| `gitops` | `ref` |  |  | Id of `gitops`. When set, changes have to go through git. |
| `createdAt` | `time` |  |  |  |
| `addresses` | `addresses` |  |  | Where the app answers inside the network, as host and port. |
| `hosts` | `texts` |  |  |  |
| `icon` | `link` |  |  | Full address of a picture, from a label, an annotation or a chart. Used when there is no logo. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `start` | Start | `restart` |  |  |
| `stop` | Stop | `restart` |  |  |
| `restart` | Restart | `restart` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is down | `state` is `down` for 1m | broken | `restart` |
| {name} restarts | `restarts` is above 3 | needs attention |  |

### database

A database server or one database in it.

Shown first: Size, Connections, Slow queries.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `degraded` (needs attention), `offline` (broken). |
| `problem` | `text` |  |  | For example `Replication has stopped`. |
| `engine` | `text` |  |  | For example `PostgreSQL`. |
| `version` | `version` |  |  |  |
| `size` | `bytes` |  | Yes |  |
| `memory` | `bytes` |  | Yes | Part of `memoryLimit`. |
| `memoryLimit` | `bytes` |  |  |  |
| `connections` | `count` |  | Yes | Part of `maxConnections`. |
| `maxConnections` | `count` |  |  |  |
| `queries` | `count` |  | Yes | Only rises. |
| `slow` | `count` |  | Yes | Queries that run for more than a minute now. |
| `blocked` | `count` |  | Yes | Queries that wait for another one now. |
| `hits` | `percent` |  |  | Reads that needed no disk. |
| `role` | `choice` |  |  | One of `main`, `copy`. Only with replication. |
| `copies` | `count` |  |  | Copies that are connected. |
| `lag` | `duration` |  | Yes |  |
| `vacuumedAt` | `time` |  |  |  |
| `startedAt` | `time` |  |  |  |
| `databases` | `rows` |  |  | Rows with `name` (text), `size` (bytes, optional). The largest first. |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is offline | `state` is `offline` for 2m | broken |  |
| {name} is degraded | `state` is `degraded` for 5m | needs attention |  |
| Connections of {name} | `connections` is above 90% for 5m | needs attention |  |
| Blocked queries in {name} | `blocked` is above 1 for 5m | needs attention |  |
| Replication of {name} is late | `lag` is above 300,000 for 5m | needs attention |  |

### stat

One number an app tells about itself, such as movies, photos or open tickets.

Shown first: Value.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `value` | `number` | Yes | Yes |  |
| `unit` | `text` |  |  | For example `movies`. |
| `order` | `number` |  |  | The lowest number is shown on the card of the app. |

### workflow

A workflow that starts when something happens.

Shown first: Last at, Runs.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken). Running now, else the result of the last run. |
| `enabled` | `flag` | Yes |  |  |
| `about` | `text` |  |  | For example `Email to documents`. |
| `lastAt` | `time` |  |  |  |
| `total` | `count` |  | Yes | Only rises. |
| `problem` | `text` |  |  |  |
| `runs` | `rows` |  |  | Rows with `at` (time), `result` (choice), `took` (duration, optional). |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `run` | Run now | `jobs` |  |  |
| `stop` | Stop | `jobs` |  |  |
| `enable` | Enable | `jobs` |  |  |
| `disable` | Disable | `jobs` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} failed | `state` is `failed` | needs attention | `run` |

## Media

### download

An item in the queue of a download client.

Shown first: Progress, Speed, Time left. Only for people with the permission `requests` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken), `stopped` (off). Scheduled while it waits, stopped while it is paused. |
| `type` | `choice` |  |  | One of `movie`, `series`, `music`, `book`, `audiobook`, `live`, `other`. |
| `note` | `text` |  |  | For example `Episode 3`. |
| `progress` | `percent` | Yes |  |  |
| `size` | `bytes` |  |  |  |
| `speed` | `rate` |  |  |  |
| `timeLeft` | `duration` |  |  |  |
| `addedAt` | `time` |  |  |  |
| `problem` | `text` |  |  | Set when it cannot continue without help. For example `No seeders`. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `pause` | Pause | `requests` |  |  |
| `resume` | Resume | `requests` |  |  |
| `accept` | Confirm | `requests` |  | Imports it although the match is uncertain |
| `replace` | Find another | `requests` |  | Removes it and searches again |
| `remove` | Remove | `requests` | `files` (flag) |  |

### missing

Something that is wanted but not in the library yet.

Shown first: Reason, Release.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `type` | `choice` | Yes |  | One of `movie`, `series`, `music`, `book`, `audiobook`, `live`, `other`. |
| `note` | `text` |  |  |  |
| `reason` | `text` |  |  | For example `Only 720p available`. |
| `releasedAt` | `time` |  |  | Can be in the future. |
| `searchedAt` | `time` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `search` | Search again | `requests` |  |  |
| `accept` | Accept | `requests` |  | Downloads the version that is available |
| `skip` | Skip | `requests` |  |  |

### release

A movie, episode or album that comes out soon.

Shown first: Release, Note.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `type` | `choice` | Yes |  | One of `movie`, `series`, `music`, `book`, `audiobook`, `live`, `other`. |
| `note` | `text` |  |  | For example `Episode 2`. |
| `releasedAt` | `time` | Yes |  |  |
| `allDay` | `flag` |  |  | True when only the date is known. |
| `wanted` | `flag` |  |  |  |
| `available` | `flag` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `want` | Download | `requests` |  |  |
| `skip` | Skip | `requests` |  |  |

### request

Something a user asked for that needs approval.

Shown first: Requested by, Requested at. Only for people with the permission `requests` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `pending` (needs attention), `approved` (fine), `declined` (off). |
| `type` | `choice` |  |  | One of `movie`, `series`, `music`, `book`, `audiobook`, `live`, `other`. |
| `user` | `text` |  |  |  |
| `requestedAt` | `time` |  |  |  |
| `size` | `bytes` |  |  |  |
| `note` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `approve` | Approve | `requests` |  |  |
| `decline` | Decline | `requests` | `reason` (text, optional) |  |

### stream

Something that somebody is watching or listening to now.

Shown first: User, Method, Bandwidth. Joined with the same thing from other plugins by `session`. Only for people with the permission `requests` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `type` | `choice` |  |  | One of `movie`, `series`, `music`, `book`, `audiobook`, `live`, `other`. |
| `user` | `text` |  |  |  |
| `device` | `text` |  |  |  |
| `screen` | `choice` |  |  | One of `tv`, `phone`, `tablet`, `laptop`, `web`, `speaker`, `other`. |
| `paused` | `flag` |  |  |  |
| `position` | `duration` |  |  | Part of `length`. |
| `length` | `duration` |  |  |  |
| `quality` | `text` |  |  | For example `4K`. |
| `method` | `choice` |  |  | One of `direct`, `transcoding`. |
| `reason` | `text` |  |  | Why it is transcoded. |
| `bandwidth` | `rate` |  |  |  |
| `video` | `text` |  |  | For example `HEVC, HDR`. |
| `audio` | `text` |  |  | For example `TrueHD 7.1`. |
| `subtitles` | `text` |  |  |  |
| `note` | `text` |  |  | For example `Season 1, episode 2`. |
| `session` | `text` |  |  | Id of the media server and of its session, for plugins that see the same stream. For example `5beb18ca/12`. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `stop` | Stop | `devices` | `message` (text, optional) |  |

## Sites

### post

A scheduled or published message on a social network.

Shown first: Publish at, Network.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken). |
| `network` | `text` | Yes |  | For example `Mastodon`. |
| `publishAt` | `time` | Yes |  |  |
| `text` | `text` |  |  |  |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `publish` | Publish now | `change` |  |  |
| `remove` | Remove | `change` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Post on {network} failed | `state` is `failed` | needs attention |  |

### route

A host name that leads to an app, from a reverse proxy, an ingress or a tunnel.

Shown first: Exposure, Response time, Requests. Joined with the same thing from other plugins by `host`, `path`. Only for people with the permission `pages` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). |
| `host` | `address` | Yes |  |  |
| `path` | `text` |  |  |  |
| `target` | `address` |  |  |  |
| `reach` | `choice` |  |  | One of `public`, `private`, `local`. Left out when nothing proves it. Public is the internet, private a network such as Tailscale. |
| `protection` | `choice` |  |  | One of `none`, `password`, `twoFactor`, `single`. |
| `encrypted` | `flag` |  |  |  |
| `requests` | `count` |  | Yes | Only rises. |
| `errors` | `count` |  | Yes | Only rises. |
| `responseTime` | `duration` |  | Yes |  |
| `usedAt` | `time` |  |  |  |
| `outsideUsedAt` | `time` |  |  | Only for a public address. The start of the logs when nobody used it. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `makePrivate` | Make private | `change` |  |  |
| `makePublic` | Make public | `change` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is public | `outsideUsedAt` is older than 30 days | needs attention | `makePrivate` |

### site

A website with its visitors.

Shown first: Visitors, Response time, Errors. Joined with the same thing from other plugins by `hosts`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` |  |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). |
| `hosts` | `texts` |  |  |  |
| `visitors` | `count` |  | Yes | Only rises. |
| `online` | `count` |  | Yes |  |
| `views` | `count` |  | Yes | Only rises. |
| `requests` | `count` |  | Yes | Only rises. |
| `errors` | `count` |  | Yes | Only rises. |
| `blocked` | `count` |  | Yes | Only rises. |
| `responseTime` | `duration` |  | Yes |  |
| `version` | `version` |  |  |  |
| `deployedAt` | `time` |  |  |  |
| `countries` | `rows` |  |  | Rows with `code` (text), `visitors` (count). Today. |
| `pages` | `rows` |  |  | Rows with `path` (text), `title` (text, optional), `views` (count). Today. |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is down | `state` is `down` for 2m | broken |  |

## Machines

### machine

A physical, virtual or container machine with its own operating system.

Shown first: CPU, Memory, Disk, Temperature. Joined with the same thing from other plugins by `machineId`, `uuid`, `macs`, `hostnames`, `ips`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `starting` (busy), `stopped` (off), `offline` (broken). Stopped is for a machine that was switched off on purpose. |
| `since` | `time` |  |  | Moment of the last state change. |
| `type` | `choice` | Yes |  | One of `physical`, `virtual`, `container`. |
| `shape` | `choice` |  |  | One of `server`, `desktop`, `mini`, `laptop`, `board`, `nas`, `router`, `switch`, `accessPoint`. |
| `host` | `ref` |  |  | Id of `machine`. The machine that runs this virtual or container machine. |
| `platform` | `ref` |  |  | Id of `platform`. Machines on the same platform can take over each other’s apps. |
| `role` | `text` |  |  | For example `Control plane`. |
| `cpu` | `percent` |  | Yes | Share of all threads together. |
| `load` | `number` |  | Yes | Running and waiting tasks, mean of 1 minute. |
| `pressure` | `percent` |  | Yes | Share of time that work waited for CPU, memory or disk. |
| `threads` | `count` |  |  |  |
| `perThread` | `rows` |  |  | Rows with `cpu` (percent). |
| `gpu` | `percent` |  | Yes |  |
| `memoryUsed` | `bytes` |  | Yes | Without cache that can be freed. Part of `memorySize`. |
| `memorySize` | `bytes` |  |  |  |
| `swapUsed` | `bytes` |  | Yes | Part of `swapSize`. |
| `swapSize` | `bytes` |  |  |  |
| `diskUsed` | `bytes` |  | Yes | Own disks, without network storage. Part of `diskSize`. |
| `diskSize` | `bytes` |  |  |  |
| `temperature` | `temperature` |  | Yes | The hottest CPU sensor. |
| `fan` | `number` |  |  | In rpm. |
| `power` | `power` |  | Yes | Draw measured or estimated for this machine. |
| `download` | `rate` |  | Yes | Received over all network cards. |
| `upload` | `rate` |  | Yes | Sent over all network cards. |
| `bootedAt` | `time` |  |  |  |
| `rebootNeeded` | `flag` |  |  |  |
| `rebootAt` | `time` |  |  | The next planned reboot. |
| `rebootReason` | `text` |  |  | For example `Kernel update`. |
| `takesApps` | `flag` |  |  | False when new apps may not start here, for example during maintenance. |
| `model` | `text` |  |  | For example `Raspberry Pi 5`. |
| `chip` | `text` |  |  | For example `AMD Ryzen 5 5560U`. |
| `arch` | `choice` |  |  | One of `amd64`, `arm64`, `arm`, `other`. |
| `os` | `text` |  |  | For example `Debian`. |
| `osVersion` | `version` |  |  |  |
| `kernel` | `version` |  |  |  |
| `autostart` | `flag` |  |  |  |
| `locked` | `text` |  |  | A task that blocks changes at the moment. For example `Migration`. |
| `tags` | `texts` |  |  |  |
| `notes` | `text` |  |  |  |
| `plugged` | `rows` |  |  | Rows with `name` (text), `path` (text, optional), `id` (text, optional). USB and serial devices an app can depend on. |
| `machineId` | `text` |  |  | Content of /etc/machine-id. |
| `uuid` | `text` |  |  | Hardware UUID. Leave out in a container machine, which sees the one of its host. |
| `macs` | `texts` |  |  | Real network cards only, no bridges. |
| `hostnames` | `texts` |  |  |  |
| `ips` | `addresses` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `reboot` | Reboot | `machines` |  |  |
| `shutdown` | Shut down | `machines` |  |  |
| `powerOff` | Force off | `machines` |  | Cuts the power without waiting for the system. Can damage data |
| `start` | Start | `machines` |  | Starts a virtual machine, or wakes a physical one over the network |
| `pauseApps` | Pause scheduling | `machines` |  | New apps start on other machines |
| `allowApps` | Allow scheduling | `machines` |  |  |
| `drain` | Move apps away | `machines` |  | Moves all apps to other machines, for example before maintenance |
| `move` | Move | `machines` | `host` (ref) | Moves a virtual or container machine to another host |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is offline | `state` is `offline` for 2m | broken |  |
| Disk of {name} | `diskUsed` is above 85% | needs attention |  |
| Memory of {name} | `memoryUsed` is above 90% for 10m | needs attention |  |
| Temperature of {name} | `temperature` is above 80 °C for 5m | needs attention |  |

### part

One container or pod of an app.

Shown first: CPU, Memory, Restarts.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). |
| `type` | `choice` | Yes |  | One of `container`, `pod`. |
| `since` | `time` |  |  |  |
| `startedAt` | `time` |  |  |  |
| `problem` | `text` |  |  | Why it stopped or does not start. For example `Out of memory`. |
| `exitCode` | `number` |  |  |  |
| `restarts` | `count` |  | Yes | Only rises. |
| `image` | `text` |  |  |  |
| `version` | `version` |  |  |  |
| `digest` | `text` |  |  |  |
| `containerId` | `text` |  |  | Id the engine gave the container, the same for every plugin. |
| `cpu` | `number` |  | Yes | Part of `cpuLimit`. In cores. |
| `cpuLimit` | `number` |  |  | In cores. |
| `memory` | `bytes` |  | Yes | Part of `memoryLimit`. |
| `memoryLimit` | `bytes` |  |  |  |
| `memoryReserved` | `bytes` |  |  |  |
| `platform` | `ref` |  |  | Id of `platform`. |
| `volumes` | `refs` |  |  | Ids of `volume`. |
| `mounts` | `rows` |  |  | Rows with `inside` (text), `outside` (text, optional), `volume` (ref, optional). |
| `ports` | `rows` |  |  | Rows with `inside` (number), `outside` (number, optional), `protocol` (choice, optional). |
| `networks` | `texts` |  |  |  |
| `archs` | `texts` |  |  | Processor types the image exists for. |
| `devices` | `texts` |  |  | Paths of devices of the machine it uses. |
| `everywhere` | `flag` |  |  | True for a part that runs once per machine and never moves. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `start` | Start | `restart` |  |  |
| `stop` | Stop | `restart` |  |  |
| `restart` | Restart | `restart` |  |  |
| `remove` | Remove | `delete` |  | Removes the container or pod. Volumes are kept |

### platform

The software that runs apps or machines, such as a container engine, a cluster or a hypervisor.

Shown first: Version, Type.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (broken). |
| `type` | `choice` | Yes |  | One of `containers`, `cluster`, `virtualization`, `storage`. |
| `version` | `version` |  |  |  |
| `machines` | `refs` |  |  | Ids of `machine`. |
| `shared` | `flag` |  |  | True when apps can move to another machine by themselves. |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is offline | `state` is `offline` for 2m | broken |  |

### ups

A battery that keeps machines running during a power outage.

Shown first: Runtime, Charge, Load. Joined with the same thing from other plugins by `serial`, `places`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (broken). |
| `onBattery` | `flag` | Yes |  | True while the mains power is gone. |
| `runtime` | `duration` |  |  | Time left on battery at the current load. |
| `charge` | `percent` | Yes | Yes |  |
| `load` | `percent` |  | Yes |  |
| `power` | `power` |  | Yes |  |
| `input` | `number` |  |  | In V. |
| `model` | `text` |  |  |  |
| `machines` | `refs` |  |  | Ids of `machine`. |
| `serial` | `text` |  |  |  |
| `places` | `texts` |  |  | Address of its server with the name it has there. For example `192.0.2.10:3493/apc`. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `test` | Test battery | `jobs` |  |  |
| `mute` | Mute alarm | `alerts` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} runs on battery | `onBattery` is `true` | broken |  |
| {name} is offline | `state` is `offline` for 5m | needs attention |  |

## Storage

### disk

One physical disk with its health.

Shown first: Life left, Temperature, Size. Joined with the same thing from other plugins by `serial`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` |  |  | One of `healthy` (fine), `rebuilding` (busy), `degraded` (needs attention), `failed` (broken). Left out when the disk does not tell its health. |
| `type` | `choice` |  |  | One of `ssd`, `hdd`, `card`, `usb`. |
| `size` | `bytes` |  |  |  |
| `lifeLeft` | `percent` |  | Yes | Write endurance that is left. |
| `written` | `bytes` |  |  |  |
| `temperature` | `temperature` |  | Yes |  |
| `runtime` | `duration` |  |  | Total time switched on. |
| `badSectors` | `count` |  |  |  |
| `problem` | `text` |  |  | For example `Reduced link speed`. |
| `model` | `text` |  |  |  |
| `path` | `text` |  |  | For example `/dev/nvme0n1`. |
| `pool` | `ref` |  |  | Id of `pool`. |
| `serial` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `test` | Test disk | `jobs` | `length` (choice) | Starts the self-test of the disk |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Disk {name} | `state` is `degraded` or `failed` | broken |  |
| Disk {name} | `lifeLeft` is below 20% | needs attention |  |
| Temperature of disk {name} | `temperature` is above 70 °C for 10m | needs attention |  |

### folder

A folder or library on a disk with its largest items.

Shown first: Size, Items. Only for people with the permission `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `type` | `choice` | Yes |  | One of `series`, `movies`, `music`, `books`, `photos`, `videos`, `files`, `downloads`, `containers`, `logs`, `other`. |
| `size` | `bytes` | Yes | Yes |  |
| `items` | `count` |  |  |  |
| `path` | `text` |  |  |  |
| `volume` | `ref` |  |  | Id of `volume`. The volume this folder is on. |
| `scannedAt` | `time` |  |  |  |
| `largest` | `rows` |  |  | Rows with `name` (text), `size` (bytes), `items` (count, optional), `usedAt` (time, optional), `inUse` (flag, optional), `unused` (ref, optional). |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `scan` | Scan now | `jobs` |  |  |

### pool

Several disks that work as one, such as a RAID array or a ZFS pool.

Shown first: Used, Layout.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `healthy` (fine), `rebuilding` (busy), `degraded` (needs attention), `failed` (broken). |
| `used` | `bytes` | Yes | Yes | Part of `size`. |
| `size` | `bytes` | Yes |  |  |
| `layout` | `text` |  |  | For example `RAIDZ1`. |
| `disks` | `refs` |  |  | Ids of `disk`. |
| `progress` | `percent` |  |  | Of a rebuild or a disk check. |
| `checkedAt` | `time` |  |  |  |
| `errors` | `count` |  |  |  |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `check` | Check disks | `jobs` |  | Reads all data and repairs what is wrong. Takes hours |
| `stopCheck` | Stop disk check | `jobs` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is degraded | `state` is `degraded` or `failed` | broken |  |
| Pool {name} | `used` is above 85% | needs attention |  |

### syncFolder

A folder that is kept the same on several devices.

Shown first: Size, Left to sync.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `synced` (fine), `syncing` (busy), `outOfSync` (needs attention), `paused` (off). |
| `size` | `bytes` |  |  |  |
| `items` | `count` |  |  |  |
| `left` | `bytes` |  |  |  |
| `speed` | `rate` |  |  |  |
| `devices` | `count` |  |  |  |
| `syncedAt` | `time` |  |  |  |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `sync` | Sync now | `jobs` |  |  |
| `pause` | Pause | `jobs` |  |  |
| `resume` | Resume | `jobs` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is out of sync | `state` is `outOfSync` for 1h | needs attention |  |

### unused

Data that nothing uses and that can be deleted.

Shown first: Size, Reason.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `type` | `choice` | Yes |  | One of `media`, `downloads`, `images`, `volumes`, `cache`, `packages`, `crashes`, `logs`, `other`. |
| `size` | `bytes` | Yes | Yes |  |
| `items` | `count` |  |  |  |
| `reason` | `text` |  |  | For example `Not used by any container`. |
| `returns` | `flag` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `remove` | Delete | `delete` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Unused data | `size` is above 250,000,000,000 | needs attention |  |

### volume

Storage that belongs to an app or is shared between apps.

Shown first: Used, Size.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `healthy` (fine), `rebuilding` (busy), `degraded` (needs attention), `failed` (broken). |
| `used` | `bytes` |  | Yes | Part of `size`. |
| `size` | `bytes` |  |  | The limit of the volume, or the size of the disk below it. |
| `taken` | `bytes` |  |  | Space one copy takes on its disk, with deleted files that are not cleaned up yet. |
| `type` | `choice` |  |  | One of `volume`, `folder`, `share`, `dataset`. |
| `path` | `text` |  |  |  |
| `pool` | `ref` |  |  | Id of `pool`. |
| `apps` | `refs` |  |  | Ids of `app`. |
| `copies` | `count` |  |  | Healthy copies on different machines. |
| `wantedCopies` | `count` |  |  |  |
| `grows` | `flag` |  |  |  |
| `shared` | `flag` |  |  | True when several copies of an app can write to it at once. |
| `inUse` | `flag` |  |  |  |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `expand` | Expand | `change` | `size` (bytes) | A volume cannot be made smaller again |
| `rebuild` | Rebuild copies | `change` |  |  |
| `remove` | Delete | `delete` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Volume {name} | `state` is `degraded` or `failed` for 10m | broken |  |
| Volume {name} | `used` will be full within 56d | needs attention | `expand` |
| Volume {name} | `used` is above 90% | needs attention | `expand` |

## Network

### adblock

A DNS server that blocks ads and trackers.

There is one of these per connection. Shown first: Queries, Blocked.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). Stopped while blocking is paused. |
| `pausedUntil` | `time` |  |  |  |
| `queries` | `count` | Yes | Yes | Only rises. |
| `blocked` | `count` | Yes | Yes | Part of `queries`. Only rises. |
| `clients` | `count` |  |  |  |
| `listed` | `count` |  |  |  |
| `listsAt` | `time` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `pause` | Pause | `devices` | `time` (duration, optional) |  |
| `resume` | Resume | `devices` |  |  |
| `refresh` | Update block lists | `jobs` |  |  |
| `allowDomain` | Allow domain | `change` | `domain` (text) |  |
| `blockDomain` | Block domain | `change` | `domain` (text) |  |

### certificate

A certificate for one or more host names.

Shown first: Expires at, Issuer. Joined with the same thing from other plugins by `fingerprint`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `hosts` | `texts` | Yes |  |  |
| `expiresAt` | `time` | Yes |  |  |
| `issuedAt` | `time` |  |  |  |
| `issuer` | `text` |  |  |  |
| `renews` | `flag` |  |  |  |
| `problem` | `text` |  |  |  |
| `fingerprint` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `renew` | Renew | `change` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Certificate {name} | `expiresAt` is less than 14 days away | needs attention |  |

### device

A phone, laptop or other device on the home network or the private network.

Shown first: Latency, Download, Last seen. Joined with the same thing from other plugins by `macs`, `hostnames`, `ips`. Only for people with the permission `devices` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (off), `blocked` (needs attention). |
| `type` | `choice` |  |  | One of `laptop`, `desktop`, `phone`, `tablet`, `tv`, `server`, `nas`, `router`, `switch`, `accessPoint`, `camera`, `smart`, `other`. |
| `network` | `choice` |  |  | One of `cable`, `wifi`, `private`. |
| `connection` | `choice` |  |  | One of `direct`, `relayed`. |
| `through` | `text` |  |  | For example `Relay in Frankfurt`. |
| `latency` | `duration` |  | Yes |  |
| `signal` | `percent` |  |  |  |
| `download` | `rate` |  | Yes |  |
| `upload` | `rate` |  | Yes |  |
| `owner` | `text` |  |  |  |
| `os` | `text` |  |  |  |
| `maker` | `text` |  |  | Found by the MAC address. For example `Apple`. |
| `lastSeenAt` | `time` |  |  |  |
| `addedAt` | `time` |  |  |  |
| `version` | `version` |  |  | Of the program that connects it to the private network. |
| `expiresAt` | `time` |  |  | After this the device has to sign in again. Left out when the key never expires or has expired already. |
| `exitNode` | `flag` |  |  | Other devices may use it as their way to the internet. |
| `routes` | `texts` |  |  | Networks that are reached through this device. For example `192.0.2.0/24`. |
| `tags` | `texts` |  |  |  |
| `shares` | `texts` |  |  |  |
| `apps` | `refs` |  |  | Ids of `app`. Apps this device may open. |
| `queries` | `count` |  | Yes | Only rises. |
| `blocked` | `count` |  | Yes | Part of `queries`. Only rises. |
| `macs` | `texts` |  |  |  |
| `hostnames` | `texts` |  |  |  |
| `ips` | `addresses` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `block` | Block | `change` |  |  |
| `unblock` | Allow | `change` |  |  |
| `remove` | Remove | `change` |  |  |
| `extend` | Disable key expiry | `change` |  |  |
| `setApps` | Change access | `change` | `apps` (refs) |  |
| `reconnect` | Reconnect | `machines` |  |  |
| `wake` | Wake | `devices` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Key of {name} | `expiresAt` is less than 7 days away | needs attention | `extend` |

### guard

A program that reads logs, finds attacks and blocks the addresses they come from.

Shown first: Blocked now, Attacks, On block lists.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `degraded` (needs attention), `stopped` (off), `down` (broken). |
| `problem` | `text` |  |  | For example `No block list is applied`. |
| `version` | `version` |  |  |  |
| `blocked` | `count` |  | Yes | Addresses blocked for attacks here. |
| `listed` | `count` |  | Yes | Addresses blocked because others reported them. |
| `alerts` | `count` |  | Yes | Only rises. |
| `parts` | `rows` |  |  | Rows with `name` (text), `running` (flag), `version` (version, optional), `seenAt` (time, optional). What applies the blocks, such as a firewall or a reverse proxy. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `block` | Block address | `change` | `address` (text), `time` (duration, optional) |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is down | `state` is `down` for 2m | broken |  |
| {name} is degraded | `state` is `degraded` for 10m | needs attention |  |

### internet

The connection to the provider.

There is one of these per connection. Shown first: Latency, Download, Upload.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (broken). |
| `since` | `time` |  |  |  |
| `latency` | `duration` |  | Yes |  |
| `download` | `rate` |  | Yes |  |
| `upload` | `rate` |  | Yes |  |
| `publicIp` | `address` |  |  |  |
| `provider` | `text` |  |  |  |
| `testedAt` | `time` |  |  |  |
| `testDownload` | `rate` |  | Yes |  |
| `testUpload` | `rate` |  | Yes |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `test` | Run speed test | `jobs` |  |  |
| `reconnect` | Reconnect | `machines` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Internet is offline | `state` is `offline` for 1m | broken |  |

### signIn

A service with the accounts of people, where they sign in for other apps.

Shown first: Sign-ins, Failed sign-ins, Users. Only for people with the permission `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `degraded` (needs attention), `stopped` (off), `down` (broken). |
| `problem` | `text` |  |  | For example `No worker is running`. |
| `version` | `version` |  |  |  |
| `users` | `count` |  | Yes | People who can sign in, without accounts of programs. |
| `unsafe` | `count` |  | Yes | Part of `users`. |
| `unsafeUsers` | `texts` |  |  | The first 50 names. |
| `signIns` | `count` |  | Yes | Only rises. |
| `failures` | `count` |  | Yes | Only rises. |
| `failedAt` | `time` |  |  |  |
| `failed` | `rows` |  |  | Rows with `at` (time), `user` (text, optional), `address` (address, optional), `app` (text, optional). The newest 20. |
| `apps` | `count` |  |  | Apps that people open with this sign-in. |
| `parts` | `rows` |  |  | Rows with `name` (text), `running` (flag), `version` (version, optional). |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `disableUser` | Disable user | `change` | `user` (text) |  |
| `enableUser` | Enable user | `change` | `user` (text) |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is down | `state` is `down` for 2m | broken |  |
| {name} is degraded | `state` is `degraded` for 10m | needs attention |  |
| Failed sign-ins on {name} | `failures` is above 20 | needs attention |  |

### threat

An address that is blocked because it attacked or guessed passwords.

Shown first: Reason, Country, Blocked until. Only for people with the permission `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `blocked` (fine), `detected` (needs attention), `released` (off). |
| `reason` | `text` |  |  | For example `SSH password guessing`. |
| `type` | `choice` |  |  | One of `address`, `range`, `country`, `network`, `user`, `other`. |
| `country` | `text` |  |  | Two letters, ISO 3166. For example `NL`. |
| `network` | `text` |  |  | The owner of the address. For example `Example Hosting`. |
| `since` | `time` | Yes |  |  |
| `until` | `time` |  |  | Left out when the block does not end. |
| `attempts` | `count` |  |  | Lines in the logs that led to it. |
| `target` | `text` |  |  | The app or machine. |
| `guard` | `ref` |  |  | Id of `guard`. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `unblock` | Unblock | `change` |  |  |

### tunnel

A way from the internet to apps at home, without an open port, such as the ones of Cloudflare and Pangolin.

Shown first: Connections, Host names.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `degraded` (needs attention), `stopped` (off), `down` (broken). |
| `connections` | `count` | Yes | Yes |  |
| `hosts` | `count` |  |  |  |
| `places` | `texts` |  |  | For example `AMS`. |
| `since` | `time` |  |  |  |
| `version` | `version` |  |  |  |
| `problem` | `text` |  |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Tunnel {name} is down | `state` is `down` for 2m | broken |  |
| Tunnel {name} is degraded | `state` is `degraded` for 10m | needs attention |  |

### vpn

A tunnel that carries the traffic of some apps to the internet.

Shown first: Server, Latency, Forwarded port.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `running` (fine), `starting` (busy), `stopped` (off), `down` (broken). |
| `since` | `time` |  |  |  |
| `provider` | `text` |  |  |  |
| `server` | `text` |  |  | For example `Zurich`. |
| `country` | `text` |  |  |  |
| `publicIp` | `address` |  |  |  |
| `port` | `count` |  |  |  |
| `latency` | `duration` |  | Yes |  |
| `apps` | `refs` |  |  | Ids of `app`. |
| `killSwitch` | `flag` |  |  | True when traffic stops while the tunnel is down. |
| `servers` | `rows` |  |  | Rows with `id` (text), `name` (text), `country` (text, optional), `latency` (duration, optional), `load` (percent, optional). |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `change` | Change server | `devices` | `server` (text, optional) |  |
| `start` | Start | `restart` |  |  |
| `stop` | Stop | `restart` |  |  |
| `restart` | Restart | `restart` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| VPN {name} is down | `state` is `down` for 1m | broken |  |

## Home

### camera

A camera with its detections. Images are never read.

Shown first: Detections, Last detection. Only for people with the permission `devices` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (broken). |
| `recording` | `flag` |  |  |  |
| `detections` | `count` |  | Yes | Only rises. |
| `detectedAt` | `time` |  |  |  |
| `byType` | `rows` |  |  | Rows with `type` (text), `count` (count). |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `record` | Start recording | `devices` |  |  |
| `stopRecord` | Stop recording | `devices` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Camera {name} is offline | `state` is `offline` for 5m | needs attention |  |

### grid

How green the power of the country or region is.

There is one of these per connection. Shown first: Renewable, CO₂.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `renewable` | `percent` | Yes | Yes |  |
| `carbon` | `number` |  | Yes | In g/kWh. |
| `region` | `text` |  |  |  |
| `mix` | `rows` |  |  | Rows with `source` (choice), `share` (percent). |
| `forecast` | `rows` |  |  | Rows with `at` (time), `renewable` (percent). One row per hour. |

### light

A light or switched plug.

Shown first: Level, Room.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (off). |
| `on` | `flag` | Yes |  |  |
| `level` | `percent` |  |  | Brightness. Left out when it cannot be dimmed. |
| `modes` | `choices` |  |  | Any of `temperature`, `color`. What can be changed besides the brightness. |
| `temperature` | `number` |  |  | Left out while a color is on. In K. |
| `color` | `text` |  |  | Left out while it is white. For example `#ffb46b`. |
| `type` | `choice` |  |  | One of `light`, `plug`, `group`. |
| `room` | `text` |  |  |  |
| `icon` | `text` |  |  |  |
| `order` | `number` |  |  | Place in lists, the lowest number first. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `set` | Set light | `devices` | `on` (flag, optional), `level` (percent, optional), `temperature` (number, optional), `color` (text, optional) |  |

### powerMeter

Measured power of one device, a group or the whole lab.

Shown first: Power, Energy.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `power` | `power` | Yes | Yes |  |
| `energy` | `energy` |  | Yes | Only rises. |
| `measures` | `choice` | Yes |  | One of `total`, `machine`, `storage`, `network`, `other`. |
| `within` | `ref` |  |  | Id of `powerMeter`. The meter that already counts this one. |

### printer

A paper or 3D printer with its current job.

Shown first: Progress, Time left.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken), `offline` (off). Scheduled while it waits for a job. |
| `type` | `choice` | Yes |  | One of `paper`, `threeD`. |
| `job` | `text` |  |  |  |
| `progress` | `percent` |  |  |  |
| `timeLeft` | `duration` |  |  |  |
| `supplies` | `rows` |  |  | Rows with `name` (text), `left` (percent). |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `pause` | Pause | `devices` |  |  |
| `resume` | Resume | `devices` |  |  |
| `cancel` | Cancel print | `devices` |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} stopped | `state` is `failed` | needs attention |  |

### scene

A scene or script that can be started.

Shown first: Room, Last use.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `room` | `text` |  |  |  |
| `usedAt` | `time` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `run` | Start | `devices` |  |  |

### sensor

A measurement or a yes or no from a device in the house.

Shown first: Value, Battery.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `online` (fine), `offline` (needs attention). |
| `type` | `choice` | Yes |  | One of `temperature`, `humidity`, `air`, `light`, `power`, `motion`, `door`, `water`, `smoke`, `lock`, `alarm`, `other`. |
| `value` | `number` |  | Yes |  |
| `unit` | `text` |  |  |  |
| `active` | `flag` |  |  | For motion, doors, leaks and smoke, a lock that is open and an alarm that is armed. |
| `battery` | `percent` |  |  |  |
| `room` | `text` |  |  |  |
| `order` | `number` |  |  | Place in lists, the lowest number first. |
| `changedAt` | `time` |  |  |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| Battery of {name} | `battery` is below 20% | needs attention |  |
| {name} is offline | `state` is `offline` for 6h | needs attention |  |

### todo

Something that waits for a person, such as a task, a chore or food that expires.

Shown first: Due, Place. Only for people with the permission `devices` or `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `open` (off), `overdue` (needs attention), `completed` (fine). Overdue when the day or time has passed. |
| `type` | `choice` | Yes |  | One of `task`, `chore`, `shopping`, `meal`, `expiry`, `maintenance`, `warranty`, `bill`, `other`. |
| `dueAt` | `time` |  |  | For a whole day 12:00 of that day. Left out without a date. |
| `wholeDay` | `flag` |  |  | True when there is a day, but no time. |
| `place` | `text` |  |  | Project, list, room or meal it belongs to. For example `Kitchen`. |
| `count` | `count` |  |  | When it stands for several, such as a shopping list. |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `complete` | Complete | `devices` |  |  |

## Git

### agent

An agent that works on code, with its task.

Shown first: Changed at, Project. Only for people with the permission `logs`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken), `pending` (needs attention). Pending while it waits for an answer. |
| `project` | `text` |  |  |  |
| `question` | `text` |  |  |  |
| `startedAt` | `time` |  |  |  |
| `changedAt` | `time` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `answer` | Answer | `change` | `text` (text) |  |
| `stop` | Stop | `change` |  |  |

### build

One run of a pipeline.

Shown first: Duration, Started at.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `scheduled` (off), `running` (busy), `succeeded` (fine), `failed` (broken). |
| `repo` | `ref` |  |  | Id of `repo`. |
| `branch` | `text` |  |  |  |
| `commit` | `text` |  |  |  |
| `startedAt` | `time` |  |  |  |
| `took` | `duration` |  |  |  |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `retry` | Retry | `jobs` |  |  |
| `cancel` | Cancel | `jobs` |  |  |

### change

A commit, or a change the site made without git.

Shown first: Author, At. Joined with the same thing from other plugins by `commit`.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `at` | `time` | Yes |  |  |
| `author` | `text` |  |  |  |
| `automatic` | `flag` |  |  | True when a service made it, not a person. |
| `type` | `choice` |  |  | One of `update`, `settings`, `install`, `remove`, `undo`, `other`. |
| `before` | `version` |  |  |  |
| `after` | `version` |  |  |  |
| `repo` | `ref` |  |  | Id of `repo`. |
| `branch` | `text` |  |  |  |
| `commit` | `text` |  |  |  |
| `undoneAt` | `time` |  |  |  |

### gitops

A set of files in git that is kept the same as what runs.

Shown first: Health, Last sync.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `synced` (fine), `syncing` (busy), `outOfSync` (needs attention). |
| `health` | `state` |  |  | One of `healthy` (fine), `rebuilding` (busy), `degraded` (needs attention), `failed` (broken). |
| `repo` | `link` |  |  |  |
| `path` | `text` |  |  |  |
| `branch` | `text` |  |  |  |
| `commit` | `text` |  |  |  |
| `syncedAt` | `time` |  |  |  |
| `automatic` | `flag` |  |  |  |
| `problem` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `sync` | Sync | `change` |  |  |
| `refresh` | Check for changes | `jobs` |  |  |
| `undo` | Roll back | `change` | `commit` (text, optional) |  |

| Alert | When | Tone | Button |
| --- | --- | --- | --- |
| {name} is out of sync | `state` is `outOfSync` for 15m | needs attention | `sync` |
| {name} failed | `health` is `failed` for 5m | broken |  |

### pullRequest

A proposed change that waits for a decision.

Shown first: Author, Opened at.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `state` | `state` | Yes |  | One of `pending` (needs attention), `approved` (fine), `declined` (off). Approved once it is merged, declined when closed. |
| `repo` | `ref` |  |  | Id of `repo`. |
| `author` | `text` |  |  |  |
| `openedAt` | `time` |  |  |  |
| `checks` | `choice` |  |  | One of `running`, `passed`, `failed`. |
| `branch` | `text` |  |  |  |
| `into` | `text` |  |  |  |

| Action | Button | Permission | Input | What |
| --- | --- | --- | --- | --- |
| `merge` | Merge | `change` |  |  |
| `close` | Close | `change` |  |  |

### repo

A git repository.

Shown first: Last push, Open pull requests.

| Field | Type | Needed | History | Notes |
| --- | --- | --- | --- | --- |
| `branch` | `text` |  |  |  |
| `pushedAt` | `time` |  |  |  |
| `pulls` | `count` |  |  |  |
| `issues` | `count` |  |  |  |
| `private` | `flag` |  |  |  |
