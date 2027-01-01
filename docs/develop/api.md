# API

Everything the site does goes through one API. With an access token, a script can use the part of it that reads.

## Get an access token

Open **Account** in the menu and choose **Add token**. Without a browser, sign in with `curl` and ask for one:

```sh
SITE=https://labstead.home.example

curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"name":"Alex","password":"..."}' $SITE/api/call/login.enter

curl -b cookies.txt -H 'Content-Type: application/json' \
  -d '{"name":"Script"}' $SITE/api/call/access.addToken
```

The answer has a `token` that starts with `plr_`. It is shown once. `access.tokens` lists the tokens of an account, `access.removeToken` removes one.

A token can only read. It sees what its account sees, and it stops working when the account is paused or removed.

## Read a list

```sh
curl -H "Authorization: Bearer $TOKEN" $SITE/api/read/items:app
```

The answer is a JSON list. Every entry has an `id` and a `name`, and the fields of its kind. The kinds are listed below. These can be read in the same way: `boards`, `connections`, `issues`, `kinds`, `plugins`, `settings` and `tasks`.

## Make a call

A call is a `POST` with JSON. Send `{}` when there is no input.

```sh
curl -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"of":[{"kind":"machine","id":"mini","field":"cpu"}],"from":1798675200000}' \
  $SITE/api/call/series.read
```

- Only calls with "Access token: Yes" accept a token. The others need the cookie of someone who signed in.
- Times are milliseconds since 1970. Sizes are bytes. Temperatures are in Celsius.
- A mistake gives a status of 400 or higher and JSON with a `code` and a `message`. For wrong input, `fields` says what is wrong per field. After too many attempts, `retryAfter` is the number of seconds to wait.

## Follow changes

`GET /api/live` is a stream of [server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events). Name the lists in `topics`.

```sh
curl -N -H "Authorization: Bearer $TOKEN" "$SITE/api/live?topics=items:app,issues"
```

Every event is JSON.

| Event | Meaning |
|---|---|
| `{"topic":"hello","client":"..."}` | The first event. Send `{"add":[...],"drop":[...]}` to `POST /api/live/<client>` to change the topics |
| `{"topic":"items:app","reset":true,"set":[...]}` | The whole list. This comes first |
| `{"topic":"items:app","set":[...],"gone":[...]}` | Entries that are new or changed, and the ids of entries that are gone |
| `{"topic":"settings","doc":{...}}` | A single document |
| `{"topic":"pulse","time":1798675200000}` | Every 20 seconds, so that a broken connection is noticed |

Changes are sent at most 4 times per second.

## Prometheus

`GET /metrics` gives every field with history in the format of Prometheus. It is off by default. Turn it on with `metrics: on` in `homelab.yaml`, see [Configuration](../guide/configuration.md).

```yaml
scrape_configs:
  - job_name: labstead
    scheme: https
    authorization:
      credentials: plr_...
    static_configs:
      - targets: [labstead.home.example]
```

A metric is called `labstead_<kind>_<field>`, for example `labstead_machine_cpu_percent`. The labels are `id`, `name`, `app` and `machine`.

<!-- Everything below this line is made by "pnpm docs:api" -->

## Lists

Read these with `GET /api/read/items:<kind>`. The permission is what an account needs to see the list. Where there are two, one is enough.

| Kind | What | Permission |
|---|---|---|
| `adblock` | A DNS server that blocks ads and trackers | `status` |
| `agent` | An agent that works on code, with its task | `logs` |
| `app` | One app as people know it, with all its containers or pods together | `status` |
| `build` | One run of a pipeline | `status` |
| `camera` | A camera with its detections. Images are never read | `devices` or `logs` |
| `certificate` | A certificate for one or more host names | `status` |
| `change` | A commit, or a change the site made without git | `status` |
| `check` | A test that asks every minute or so if something answers | `status` |
| `database` | A database server or one database in it | `status` |
| `device` | A phone, laptop or other device on the home network or the private network | `devices` or `logs` |
| `disk` | One physical disk with its health | `status` |
| `download` | An item in the queue of a download client | `requests` or `logs` |
| `event` | Something that happened, such as a restart or an outage | `status` |
| `folder` | A folder or library on a disk with its largest items | `logs` |
| `gitops` | A set of files in git that is kept the same as what runs | `status` |
| `grid` | How green the power of the country or region is | `status` |
| `guard` | A program that reads logs, finds attacks and blocks the addresses they come from | `status` |
| `internet` | The connection to the provider | `status` |
| `issue` | An open alert of another service that belongs in Needs attention | `status` |
| `job` | A task that runs on a schedule | `status` |
| `light` | A light or switched plug | `status` |
| `logError` | Identical error lines in the logs, grouped into one | `logs` |
| `machine` | A physical, virtual or container machine with its own operating system | `status` |
| `missing` | Something that is wanted but not in the library yet | `status` |
| `part` | One container or pod of an app | `status` |
| `platform` | The software that runs apps or machines, such as a container engine, a cluster or a hypervisor | `status` |
| `pool` | Several disks that work as one, such as a RAID array or a ZFS pool | `status` |
| `post` | A scheduled or published message on a social network | `status` |
| `powerMeter` | Measured power of one device, a group or the whole lab | `status` |
| `printer` | A paper or 3D printer with its current job | `status` |
| `pullRequest` | A proposed change that waits for a decision | `status` |
| `quota` | A limit of a plan or service that fills up and starts again | `status` |
| `release` | A movie, episode or album that comes out soon | `status` |
| `repo` | A git repository | `status` |
| `request` | Something a user asked for that needs approval | `requests` or `logs` |
| `route` | A host name that leads to an app, from a reverse proxy, an ingress or a tunnel | `pages` or `logs` |
| `scene` | A scene or script that can be started | `status` |
| `sensor` | A measurement or a yes or no from a device in the house | `status` |
| `signIn` | A service with the accounts of people, where they sign in for other apps | `logs` |
| `site` | A website with its visitors | `status` |
| `stat` | One number an app tells about itself, such as movies, photos or open tickets | `status` |
| `stream` | Something that somebody is watching or listening to now | `requests` or `logs` |
| `syncFolder` | A folder that is kept the same on several devices | `status` |
| `threat` | An address that is blocked because it attacked or guessed passwords | `logs` |
| `todo` | Something that waits for a person, such as a task, a chore or food that expires | `devices` or `logs` |
| `tunnel` | A way from the internet to apps at home, without an open port, such as the ones of Cloudflare and Pangolin | `status` |
| `unused` | Data that nothing uses and that can be deleted | `status` |
| `update` | A newer version of an app, chart, package list, firmware, platform or appliance | `status` |
| `ups` | A battery that keeps machines running during a power outage | `status` |
| `volume` | Storage that belongs to an app or is shared between apps | `status` |
| `vpn` | A tunnel that carries the traffic of some apps to the internet | `status` |
| `workflow` | A workflow that starts when something happens | `status` |

## Calls

The permissions are explained in [Access](../guide/access.md#what-the-permissions-mean). The names of answers are types in `packages/protocol/src`.

## Access

#### access.list

Lists people, agents and the assistant with what they may do.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `Account[]`

No input.

#### access.save

Changes the name, level, exceptions or apps of an account, or pauses it.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `Account`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |
| `name` | `string` |  | 1 to 40 characters |
| `mail` | `"" \| string` |  |  |
| `level` | `string` |  |  |
| `marks` | `{ name: "allow" \| "ask" \| "block" }` |  |  |
| `apps` | `string[] \| null` |  |  |
| `paused` | `boolean` |  |  |

#### access.invite

Makes an account and an invite link that works for 24 hours.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ account: Account; link: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | 1 to 40 characters |
| `mail` | `"" \| string` |  |  |
| `level` | `string` | Yes |  |
| `marks` | `{ name: "allow" \| "ask" \| "block" }` |  |  |
| `apps` | `string[] \| null` |  |  |

#### access.agent

Makes an account for an agent, with a token that is shown once.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ account: Account; token: string; address: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | 1 to 40 characters |
| `client` | `string` | Yes |  |
| `level` | `string` | Yes |  |
| `marks` | `{ name: "allow" \| "ask" \| "block" }` |  |  |
| `apps` | `string[] \| null` |  |  |

#### access.remove

Removes an account.

- **Permission:** `access`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### access.methods

Lists the own passkeys and password.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** `SignInMethod[]`

No input.

#### access.forget

Removes one of the own ways to sign in.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `method` | `string` | Yes |  |

#### access.password

Sets or changes the own password.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `current` | `string` |  | At most 128 characters |
| `next` | `string` | Yes | 12 to 128 characters |

#### access.code

Makes a login code for someone who can not sign in anymore.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ code: string; link: string; until: number }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### access.expect

Keeps the level for an agent that is about to sign in, for 10 minutes.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ address: string; until: number }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `client` | `string` | Yes | At most 40 characters |
| `level` | `string` | Yes |  |
| `marks` | `{ name: "allow" \| "ask" \| "block" }` |  |  |
| `apps` | `string[] \| null` |  |  |

#### access.request

Reads which agent asks for access.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `AgentRequest`

| Input | Type | Required | Notes |
|---|---|---|---|
| `query` | `string` | Yes | At most 8000 characters |

#### access.answer

Connects the agent that asks for access, or declines it.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ link: string; account: Account | null }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `query` | `string` | Yes | At most 8000 characters |
| `yes` | `boolean` | Yes |  |
| `name` | `string` |  | 1 to 40 characters |
| `level` | `string` |  |  |
| `marks` | `{ name: "allow" \| "ask" \| "block" }` |  |  |
| `apps` | `string[] \| null` |  |  |

#### access.provider

Reads the sign-in provider.

- **Permission:** The owner
- **Access token:** No
- **Returns:** `SignInProvider | null`

No input.

#### access.setProvider

Sets up the sign-in provider, or removes it.

- **Permission:** The owner
- **Access token:** No
- **Returns:** `SignInProvider | null`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | 1 to 40 characters |
| `issuer` | `string` | Yes | At most 300 characters. Web address |
| `client` | `string` | Yes | 1 to 300 characters |
| `secret` | `string` |  | At most 2000 characters |
| `on` | `boolean` | Yes |  |
| `level` | `"guest" \| "member" \| "admin" \| null` | Yes |  |
| `passwords` | `boolean` | Yes |  |

#### access.addresses

Lists the addresses this site may be opened at.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `KnownAddress[]`

No input.

#### access.address

Allows an address, or removes it.

- **Permission:** `access`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `host` | `string` | Yes | 1 to 260 characters |
| `allowed` | `boolean` | Yes |  |

#### access.tokens

Lists the own access tokens.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** `ReadToken[]`

No input.

#### access.addToken

Makes an access token that can only read. It is shown once.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** `{ token: string; entry: ReadToken }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | 1 to 40 characters |

#### access.removeToken

Removes an own access token.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### access.log

Reads what people, agents and the assistant did.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `LogEntry[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `before` | `number` |  |  |
| `who` | `string` |  |  |
| `limit` | `number` |  | At most 200. Default 50 |

## Actions

#### actions.run

Runs an action of a plugin, such as restarting an app. The action has its own permission.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `action` | `string` | Yes | At most 160 characters |
| `kind` | `string` |  | At most 80 characters |
| `id` | `string` |  | At most 300 characters |
| `input` | `{ name: any }` |  | Default {} |

## Alerts

#### alerts.mute

Mutes one alert, or all of them, until a time.

- **Permission:** `alerts`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string \| null` | Yes |  |
| `until` | `number \| null` | Yes |  |

#### alerts.test

Sends a test message to an alert channel.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `{ ok: boolean; fault?: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `channel` | `string` | Yes |  |

## Apps

#### apps.setup

Reads the settings of an app, such as its image, memory and variables.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `SetupView`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

#### apps.files

Reads the files that describe an app.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `AppFile[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

#### apps.plan

Shows what would change in the files, without changing anything.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `AppPlan`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `change` | `object` |  |  |
| `change.image` | `string` |  | At most 400 characters |
| `change.memory` | `number \| null` |  |  |
| `change.reserved` | `number \| null` |  |  |
| `change.cpu` | `number \| null` |  |  |
| `change.wait` | `number \| null` |  |  |
| `change.replicas` | `number` |  | 0 to 50. Whole number |
| `change.restart` | `"always" \| "failure" \| "never"` |  |  |
| `change.reach` | `"public" \| "private" \| "local"` |  |  |
| `change.machines` | `string[]` |  |  |
| `change.storage` | `object[]` |  |  |
| `change.storage[].id` | `string` | Yes |  |
| `change.storage[].size` | `number` | Yes |  |
| `change.variables` | `object[]` |  |  |
| `change.variables[].name` | `string` | Yes |  |
| `change.variables[].value` | `string` |  | At most 20000 characters |
| `change.variables[].secret` | `string` |  |  |
| `files` | `object[]` |  | 1 to 20 entries |
| `files[].path` | `string` | Yes | At most 1000 characters |
| `files[].version` | `string` | Yes | At most 80 characters |
| `files[].text` | `string` | Yes | At most 1000000 characters |

#### apps.apply

Changes the settings of an app, directly or through git.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `change` | `object` |  |  |
| `change.image` | `string` |  | At most 400 characters |
| `change.memory` | `number \| null` |  |  |
| `change.reserved` | `number \| null` |  |  |
| `change.cpu` | `number \| null` |  |  |
| `change.wait` | `number \| null` |  |  |
| `change.replicas` | `number` |  | 0 to 50. Whole number |
| `change.restart` | `"always" \| "failure" \| "never"` |  |  |
| `change.reach` | `"public" \| "private" \| "local"` |  |  |
| `change.machines` | `string[]` |  |  |
| `change.storage` | `object[]` |  |  |
| `change.storage[].id` | `string` | Yes |  |
| `change.storage[].size` | `number` | Yes |  |
| `change.variables` | `object[]` |  |  |
| `change.variables[].name` | `string` | Yes |  |
| `change.variables[].value` | `string` |  | At most 20000 characters |
| `change.variables[].secret` | `string` |  |  |
| `files` | `object[]` |  | 1 to 20 entries |
| `files[].path` | `string` | Yes | At most 1000 characters |
| `files[].version` | `string` | Yes | At most 80 characters |
| `files[].text` | `string` | Yes | At most 1000000 characters |

#### apps.changes

Lists the latest changes of an app.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `AppChange[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `days` | `number` |  | At most 365. Default 30 |

#### apps.merge

Merges a proposed change of an app.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `change` | `string` | Yes |  |

#### apps.close

Closes a proposed change of an app without merging it.

- **Permission:** `change`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `change` | `string` | Yes |  |

#### apps.undo

Undoes an earlier change of an app.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `change` | `string` | Yes |  |

#### apps.reveal

Shows the value of one secret variable.

- **Permission:** `secrets`
- **Access token:** No
- **Returns:** `{ value: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `name` | `string` | Yes |  |

## Assistant

#### assistant.models

Lists the AI models that can be used.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `Model[]`

No input.

#### assistant.talks

Lists the own chats.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `TalkHead[]`

No input.

#### assistant.talk

Reads one of the own chats.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `Talk`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### assistant.forget

Deletes one of the own chats.

- **Permission:** `status`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### assistant.stop

Stops an answer that is being written.

- **Permission:** `status`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### assistant.usage

Shows what the assistant used and what it cost.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `Usage`

No input.

#### assistant.draft

Makes a draft of a widget from a description.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** `Draft`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` |  |  |
| `ask` | `string` | Yes | At most 600 characters |
| `before` | `object` |  |  |
| `before.title` | `string` | Yes | At most 24 characters |
| `before.reads` | `string` | Yes |  |
| `before.shows` | `("number" \| "line" \| "bars" \| "graph" \| "meter" \| "list" \| "button")[]` | Yes | 1 to 3 entries |
| `before.filter` | `string` |  |  |
| `before.sort` | `"highest" \| "lowest" \| "newest"` |  |  |
| `before.total` | `"sum" \| "mean"` |  |  |
| `before.size` | `"small" \| "medium" \| "large"` | Yes |  |
| `before.action` | `string` |  |  |
| `before.period` | `string` |  |  |
| `widgets` | `object[]` |  | At most 200 entries. Default [] |
| `widgets[].kind` | `string` | Yes | At most 80 characters |
| `widgets[].name` | `string` | Yes | At most 60 characters |
| `widgets[].what` | `string` | Yes | At most 200 characters |
| `widgets[].sizes` | `("1x1" \| "2x1" \| "2x2")[]` | Yes | 1 to 3 entries |
| `widgets[].source` | `string` |  | At most 80 characters |

#### assistant.keep

Saves a widget that the assistant made.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** `MadeWidget`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` |  |  |
| `recipe` | `object` | Yes |  |
| `recipe.title` | `string` | Yes | At most 24 characters |
| `recipe.reads` | `string` | Yes |  |
| `recipe.shows` | `("number" \| "line" \| "bars" \| "graph" \| "meter" \| "list" \| "button")[]` | Yes | 1 to 3 entries |
| `recipe.filter` | `string` |  |  |
| `recipe.sort` | `"highest" \| "lowest" \| "newest"` |  |  |
| `recipe.total` | `"sum" \| "mean"` |  |  |
| `recipe.size` | `"small" \| "medium" \| "large"` | Yes |  |
| `recipe.action` | `string` |  |  |
| `recipe.period` | `string` |  |  |
| `talk` | `object[]` |  | Default [] |
| `talk[].ask` | `string` | Yes |  |
| `talk[].steps` | `object[]` | Yes |  |
| `talk[].steps[].icon` | `string` | Yes |  |
| `talk[].steps[].text` | `string` | Yes |  |
| `talk[].text` | `string` | Yes |  |

#### assistant.drop

Deletes a widget that the assistant made.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### assistant.look

Lets the assistant look for the cause of an alert.

- **Permission:** `alerts`
- **Access token:** No
- **Returns:** `Report`

| Input | Type | Required | Notes |
|---|---|---|---|
| `issue` | `string` | Yes |  |

## Pages

#### boards.save

Adds or changes a page.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** `Board`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 60 characters |
| `name` | `string` | Yes | 1 to 40 characters |
| `icon` | `string` |  | At most 40 characters |
| `widgets` | `object[]` | Yes | At most 120 entries |
| `widgets[].id` | `string` | Yes | At most 120 characters |
| `widgets[].kind` | `string` | Yes | At most 80 characters |
| `widgets[].size` | `"1x1" \| "2x1" \| "2x2"` | Yes |  |
| `widgets[].style` | `string` |  | At most 40 characters |
| `widgets[].source` | `string` |  | At most 200 characters |
| `widgets[].title` | `string` |  | At most 40 characters |
| `widgets[].warn` | `number` |  |  |
| `widgets[].options` | `{ name: string \| number \| boolean }` |  |  |
| `auto` | `boolean` |  |  |
| `wishes` | `object` |  |  |
| `wishes.first` | `object[]` | Yes |  |
| `wishes.first[].id` | `string` | Yes | At most 120 characters |
| `wishes.first[].kind` | `string` | Yes | At most 80 characters |
| `wishes.first[].size` | `"1x1" \| "2x1" \| "2x2"` | Yes |  |
| `wishes.first[].style` | `string` |  | At most 40 characters |
| `wishes.first[].source` | `string` |  | At most 200 characters |
| `wishes.first[].title` | `string` |  | At most 40 characters |
| `wishes.first[].warn` | `number` |  |  |
| `wishes.first[].options` | `{ name: string \| number \| boolean }` |  |  |
| `wishes.large` | `object[]` | Yes |  |
| `wishes.large[].id` | `string` | Yes | At most 120 characters |
| `wishes.large[].kind` | `string` | Yes | At most 80 characters |
| `wishes.large[].size` | `"1x1" \| "2x1" \| "2x2"` | Yes |  |
| `wishes.large[].style` | `string` |  | At most 40 characters |
| `wishes.large[].source` | `string` |  | At most 200 characters |
| `wishes.large[].title` | `string` |  | At most 40 characters |
| `wishes.large[].warn` | `number` |  |  |
| `wishes.large[].options` | `{ name: string \| number \| boolean }` |  |  |
| `wishes.more` | `object[]` | Yes |  |
| `wishes.more[].id` | `string` | Yes | At most 120 characters |
| `wishes.more[].kind` | `string` | Yes | At most 80 characters |
| `wishes.more[].size` | `"1x1" \| "2x1" \| "2x2"` | Yes |  |
| `wishes.more[].style` | `string` |  | At most 40 characters |
| `wishes.more[].source` | `string` |  | At most 200 characters |
| `wishes.more[].title` | `string` |  | At most 40 characters |
| `wishes.more[].warn` | `number` |  |  |
| `wishes.more[].options` | `{ name: string \| number \| boolean }` |  |  |
| `order` | `number` |  | At least 0. Whole number |

#### boards.order

Changes the order of the pages.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `ids` | `string[]` | Yes |  |

#### boards.ready

Lists pages that can be made from what is connected.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** `Board[]`

No input.

#### boards.remove

Removes a page.

- **Permission:** `pages`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

## Uptime checks

#### checks.save

Adds or changes an uptime check.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `OwnCheck`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` |  | At most 300 characters |
| `name` | `string` | Yes | 1 to 60 characters |
| `target` | `string` | Yes | 1 to 500 characters |
| `every` | `number` |  | 20000 to 86400000. Whole number |

#### checks.remove

Removes an uptime check.

- **Permission:** `change`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

#### checks.pause

Pauses an uptime check, or resumes it.

- **Permission:** `alerts`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `paused` | `boolean` | Yes |  |

#### checks.run

Runs an uptime check now.

- **Permission:** `jobs`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

## Connections

#### connections.test

Tests an address and key without saving them.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `{ ok: boolean; fault?: string; code?: string; about?: string; version?: string; same?: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `plugin` | `string` | Yes | At most 200 characters |
| `id` | `string` |  | At most 200 characters |
| `fields` | `{ name: string }` | Yes |  |
| `app` | `string` |  | At most 200 characters |

#### connections.save

Adds or changes a connection.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `Connection`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` |  | At most 200 characters |
| `plugin` | `string` | Yes | At most 200 characters |
| `name` | `string` |  | At most 60 characters |
| `fields` | `{ name: string }` | Yes |  |
| `app` | `string \| null` |  |  |

#### connections.remove

Removes a connection and its keys.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |

#### connections.trusted

Lists the certificates and SSH keys that are remembered for a connection.

- **Permission:** `plugins`
- **Access token:** Yes
- **Returns:** `Trusted[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |

#### connections.trust

Accepts a changed certificate or SSH key, or forgets a remembered one.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |
| `place` | `string` | Yes | At most 300 characters |
| `fingerprint` | `string \| null` | Yes |  |

#### connections.unlock

Connects an app that was found, with the key from its own settings.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `Connection`

| Input | Type | Required | Notes |
|---|---|---|---|
| `found` | `string` | Yes | At most 200 characters |

#### connections.signIn

Starts signing in to a service with a code.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `{ code: string; link: string; until: number; poll: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `plugin` | `string` | Yes | At most 200 characters |
| `fields` | `{ name: string }` | Yes |  |

#### connections.signed

Asks if signing in with a code is finished.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `{ state: 'waiting' | 'done' | 'refused'; connection?: Connection }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `poll` | `string` | Yes |  |

## Discovery

#### discovery.scan

Looks for apps and devices again.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `network` | `boolean` |  | Default false |

#### discovery.seek

Looks for the address of the apps of these plugins on this server, known machines and the home network.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `plugins` | `string[]` | Yes | At most 100 entries |
| `network` | `boolean` |  | Default false |

#### discovery.ignore

Ignores something that was found, or shows it again.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |
| `ignored` | `boolean` | Yes |  |

#### discovery.join

Connects something that was found.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |

## Import

#### imports.preview

Shows what would come over from another dashboard or monitor.

- **Permission:** The owner
- **Access token:** No
- **Returns:** `ImportPreview`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 80 characters |
| `files` | `{ name: string }` |  |  |

#### imports.apply

Takes over links, connections, checks and pages from another tool.

- **Permission:** The owner
- **Access token:** No
- **Returns:** `ImportResult`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 80 characters |
| `files` | `{ name: string }` |  |  |

## Past alerts

#### issues.past

Lists alerts that have ended.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `Issue[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `days` | `number` |  | 1 to 90. Default 30 |
| `kind` | `string` |  | At most 80 characters |
| `id` | `string` |  | At most 300 characters |
| `app` | `string` |  | At most 300 characters |
| `limit` | `number` |  | 1 to 500. Whole number. Default 100 |

## Items

#### items.name

Gives an item its own name or logo. Empty puts the original back.

- **Permission:** `change`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | `string` | Yes | At most 80 characters |
| `id` | `string` | Yes | At most 300 characters |
| `name` | `string \| null` |  |  |
| `logo` | `string \| null` |  |  |

#### items.icon

Reads the icon of the website of an app. The name of the logo, or null when there is none.

- **Permission:** `change`
- **Access token:** No
- **Returns:** `{ logo: string | null }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | `string` | Yes | At most 80 characters |
| `id` | `string` | Yes | At most 300 characters |

#### items.hide

Hides an item, or shows it again.

- **Permission:** `change`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | `string` | Yes | At most 80 characters |
| `id` | `string` | Yes | At most 300 characters |
| `hidden` | `boolean` | Yes |  |

#### items.join

Joins items that are the same thing, seen by several plugins.

- **Permission:** `change`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | `string` | Yes | At most 80 characters |
| `ids` | `string[]` | Yes | 2 to 10 entries |

#### items.split

Splits an item that was joined into its separate parts.

- **Permission:** `change`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `kind` | `string` | Yes | At most 80 characters |
| `id` | `string` | Yes | At most 300 characters |

## Signing in

#### login.claim

Starts making the owner account of a new site.

- **Permission:** Nobody has to be signed in
- **Access token:** No
- **Returns:** `{ ticket: string; until: number }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | 1 to 40 characters |
| `code` | `string` |  | At most 40 characters |
| `timeZone` | `string` |  | At most 60 characters |
| `language` | `string` |  | At most 40 characters |

#### login.ticket

Reads for whom an invite or login code is.

- **Permission:** Nobody has to be signed in
- **Access token:** No
- **Returns:** `Ticket`

| Input | Type | Required | Notes |
|---|---|---|---|
| `ticket` | `string` | Yes | 8 to 100 characters |

#### login.password

Sets a password with an invite or login code, and signs in.

- **Permission:** Nobody has to be signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `ticket` | `string` | Yes | 8 to 100 characters |
| `password` | `string` | Yes | 12 to 128 characters |

#### login.enter

Signs in with a name and password.

- **Permission:** Nobody has to be signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | 1 to 40 characters |
| `password` | `string` | Yes | 1 to 128 characters |

#### login.provider

Starts signing in with the provider, and returns its address.

- **Permission:** Nobody has to be signed in
- **Access token:** No
- **Returns:** `{ link: string }`

No input.

#### login.leave

Signs out here, or everywhere.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `everywhere` | `boolean` |  | Default false |

## Log errors

#### logs.ignore

Ignores a log error, or shows it again.

- **Permission:** `alerts`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `ignored` | `boolean` |  | Default true |

## Metrics

#### metrics.query

Sends a query to the connected metrics database.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `{ name: string; points: SeriesPoint[] }[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `query` | `string` | Yes | At most 4000 characters |
| `from` | `number` | Yes |  |
| `to` | `number` |  |  |
| `points` | `number` |  | 2 to 1200. Whole number. Default 140 |

## Plugins

#### plugins.catalog

Lists every plugin that can be used.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `PluginEntry[]`

No input.

#### plugins.turn

Turns a plugin on or off.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |
| `on` | `boolean` | Yes |  |

#### plugins.rights

Changes what a plugin may do.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |
| `rights` | `{ name: "allow" \| "ask" \| "block" }` | Yes |  |

#### plugins.settings

Changes the settings of a plugin, such as its refresh interval and days of history.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |
| `settings` | `{ name: any }` |  |  |
| `refresh` | `number \| null` |  |  |
| `keep` | `number` |  | 1 to 3650 |
| `updates` | `"auto" \| "ask" \| "off"` |  |  |
| `alerts` | `boolean` |  |  |

#### plugins.add

Adds a plugin from another source.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `{ id: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `source` | `string` | Yes | At most 500 characters |
| `replace` | `boolean` |  |  |

#### plugins.upload

Adds a plugin from the text of a YAML file or a built plugin.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** `{ id: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` | Yes | At most 200 characters |
| `text` | `string` | Yes | 1 to 5000000 characters |
| `replace` | `boolean` |  |  |

#### plugins.remove

Removes a plugin that was added.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |

#### plugins.accept

Accepts the new permissions a plugin asks for after an update.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |
| `rights` | `{ name: "allow" \| "ask" \| "block" }` | Yes |  |

#### plugins.decline

Declines the new permissions a plugin asks for, so the installed version stays until the next one.

- **Permission:** `plugins`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 200 characters |

## Push notifications

#### push.add

Turns on push notifications for this browser.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `endpoint` | `string` | Yes | Web address |
| `keys` | `object` | Yes |  |
| `keys.p256dh` | `string` | Yes |  |
| `keys.auth` | `string` | Yes |  |
| `name` | `string` | Yes | At most 60 characters |

#### push.remove

Turns off push notifications for this browser.

- **Permission:** Everyone who is signed in
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `endpoint` | `string` | Yes |  |

## Questions

#### questions.ask

Asks a plugin a question, such as which programs use the most memory.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `unknown`

| Input | Type | Required | Notes |
|---|---|---|---|
| `question` | `string` | Yes | At most 160 characters |
| `kind` | `string` |  | At most 80 characters |
| `id` | `string` |  | At most 300 characters |
| `input` | `{ name: any }` |  | Default {} |

## History

#### series.read

Reads the history of one or more fields as points for a chart.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `Series[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `of` | `object[]` | Yes | 1 to 80 entries |
| `of[].kind` | `string` | Yes | At most 80 characters |
| `of[].id` | `string` | Yes | At most 300 characters |
| `of[].field` | `string` | Yes | At most 80 characters |
| `from` | `number` | Yes |  |
| `to` | `number` |  |  |
| `points` | `number` |  | 2 to 1200. Whole number. Default 140 |

#### series.sums

Adds up the history of one or more fields per hour or per day.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `SeriesSums[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `of` | `object[]` | Yes | 1 to 80 entries |
| `of[].kind` | `string` | Yes | At most 80 characters |
| `of[].id` | `string` | Yes | At most 300 characters |
| `of[].field` | `string` | Yes | At most 80 characters |
| `from` | `number` | Yes |  |
| `to` | `number` |  |  |
| `by` | `"hour" \| "day"` | Yes |  |

## Settings

#### settings.save

Changes settings. Only what is sent changes.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `Settings`

| Input | Type | Required | Notes |
|---|---|---|---|
| `name` | `string` |  | 1 to 30 characters |
| `units` | `object` |  |  |
| `units.temperature` | `"celsius" \| "fahrenheit"` |  |  |
| `units.clock` | `24 \| 12` |  |  |
| `units.currency` | `string` |  | At most 4 characters |
| `units.energyPrice` | `number` |  | 0 to 1000 |
| `units.timeZone` | `string` |  |  |
| `look` | `object` |  |  |
| `look.accent` | `string` |  |  |
| `look.ground` | `"glow" \| "soft" \| "plain"` |  |  |
| `look.health` | `boolean` |  |  |
| `look.size` | `90 \| 100 \| 110 \| 125` |  |  |
| `look.corners` | `"round" \| "small" \| "none"` |  |  |
| `look.motion` | `boolean` |  |  |
| `save` | `"direct" \| "commit" \| "pull"` |  |  |
| `assistant` | `object` |  |  |
| `assistant.on` | `boolean` |  |  |
| `assistant.model` | `string \| null` |  |  |
| `assistant.fast` | `string \| null` |  |  |
| `assistant.mode` | `"read" \| "ask" \| "full"` |  |  |
| `assistant.investigate` | `boolean` |  |  |
| `assistant.budget` | `number \| null` |  |  |
| `metrics` | `boolean` |  |  |
| `icons` | `boolean` |  |  |
| `limits` | `{ name: number \| null }` |  |  |
| `alerts` | `object` |  |  |
| `alerts.jobs` | `boolean` |  |  |
| `alerts.updates` | `boolean` |  |  |
| `alerts.muted` | `number \| null` |  |  |
| `alerts.channels` | `string[]` |  |  |
| `alerts.quiet` | `object \| null` |  |  |
| `alerts.quiet.from` | `string` | Yes |  |
| `alerts.quiet.to` | `string` | Yes |  |

#### settings.file

Reads all settings as homelab.yaml.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ text: string }`

No input.

#### settings.check

Checks a homelab.yaml and shows what it would change.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ faults: FileFault[]; changes: string[] }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `text` | `string` | Yes | At most 200000 characters |

#### settings.apply

Applies a homelab.yaml, or returns its mistakes with line numbers.

- **Permission:** `access`
- **Access token:** No
- **Returns:** `{ faults: FileFault[] }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `text` | `string` | Yes | At most 200000 characters |

## Setup

#### setup.finish

Ends the setup and makes the chosen pages.

- **Permission:** The owner
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `pages` | `string[] \| null` | Yes |  |

#### setup.pages

Lists the pages that can be made from what is connected.

- **Permission:** The owner
- **Access token:** No
- **Returns:** `{ id: string; name: string; icon: string; widgets: number; sizes: Size[] }[]`

No input.

## Disk usage

#### space.roots

Lists the disks with what fills them.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `SpaceRoot[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `depth` | `number` |  | 1 to 4. Whole number. Default 2 |

#### space.open

Opens one folder or group on a disk.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `SpaceNode`

| Input | Type | Required | Notes |
|---|---|---|---|
| `root` | `string` | Yes | At most 600 characters |
| `id` | `string` | Yes | At most 600 characters |
| `depth` | `number` |  | 1 to 3. Whole number. Default 2 |

#### space.scan

Scans the disks again.

- **Permission:** `jobs`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `root` | `string` |  | At most 600 characters |
| `wake` | `boolean` |  | Default false |

#### space.growth

Shows how disk usage changed over time.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `SpaceGrowth`

| Input | Type | Required | Notes |
|---|---|---|---|
| `root` | `string` |  | At most 600 characters |
| `days` | `number` |  | 7 to 400. Whole number. Default 90 |

#### space.unused

Lists data that nothing uses.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `SpaceUnused[]`

No input.

#### space.paths

Lists the folders and files behind unused data.

- **Permission:** `delete`
- **Access token:** No
- **Returns:** `{ path: string; bytes: number }[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 600 characters |

#### space.clean

Deletes unused data.

- **Permission:** `delete`
- **Access token:** No
- **Returns:** `Task[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `ids` | `string[]` | Yes | 1 to 50 entries |
| `bytes` | `number` | Yes | At least 0 |

## App catalog

#### store.apps

Lists the apps that can be installed.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `StoreApp[]`

No input.

#### store.app

Reads one app that can be installed, with its settings and places to install it.

- **Permission:** `install`
- **Access token:** Yes
- **Returns:** `StoreDetails`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 80 characters |
| `target` | `string` |  | At most 400 characters |

#### store.plan

Shows the files an installation would write, without installing.

- **Permission:** `install`
- **Access token:** No
- **Returns:** `{ files: Change[]; warnings: string[] }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 80 characters |
| `target` | `string` | Yes | At most 400 characters |
| `values` | `{ name: string }` | Yes |  |

#### store.install

Installs an app.

- **Permission:** `install`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 80 characters |
| `target` | `string` | Yes | At most 400 characters |
| `values` | `{ name: string }` | Yes |  |

#### store.remove

Removes an app, with or without its data.

- **Permission:** `delete`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `app` | `string` | Yes | At most 300 characters |
| `data` | `boolean` | Yes |  |

## Tasks

#### tasks.stop

Stops a running task.

- **Permission:** `status`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |

#### tasks.log

Reads the log of a task after a line number, such as the output of a package manager.

- **Permission:** `logs`
- **Access token:** Yes
- **Returns:** `TaskLines`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 80 characters |
| `after` | `number` |  | At least 0. Whole number. Default 0 |
| `limit` | `number` |  | 1 to 6000. Whole number. Default 2000 |

#### tasks.approve

Approves or declines a task that waits for approval.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes |  |
| `yes` | `boolean` | Yes |  |

## Updates

#### updates.check

Looks for updates now, for everything or for one item.

- **Permission:** `status`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` |  | At most 300 characters |

#### updates.install

Installs updates now, at a time, in the maintenance window or when the app is idle.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `ids` | `string[]` | Yes | 1 to 200 entries |
| `when` | `"now" \| "window" \| "idle" \| number` | Yes |  |
| `anyway` | `boolean` |  |  |

#### updates.cancel

Cancels an update that is scheduled.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

#### updates.skip

Skips an update, or offers it again.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `skip` | `boolean` | Yes |  |

#### updates.undo

Rolls back an installed update.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

#### updates.past

Lists updates that were installed, failed or rolled back.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `Past[]`

| Input | Type | Required | Notes |
|---|---|---|---|
| `before` | `number` |  |  |
| `limit` | `number` |  | 1 to 200. Whole number. Default 60 |

#### updates.tracked

Lists everything that is checked for updates, with its version.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `Tracked[]`

No input.

#### updates.policy

Changes how one item is updated.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
| `policy` | `object` | Yes |  |
| `policy.how` | `"auto" \| "manual" \| "off"` |  |  |
| `policy.pin` | `boolean` |  |  |
| `policy.pre` | `boolean` |  |  |

#### updates.rules

Changes the rules for all updates.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `small` | `"auto" \| "manual"` |  |  |
| `major` | `"auto" \| "manual"` |  |  |
| `security` | `boolean` |  |  |
| `age` | `0 \| 1 \| 3 \| 7` |  |  |
| `window` | `object \| null` |  |  |
| `window.from` | `string` | Yes |  |
| `window.to` | `string` | Yes |  |
| `parallel` | `1 \| 3 \| 0` |  |  |
| `group` | `boolean` |  |  |
| `failure` | `"undo" \| "tell"` |  |  |

#### updates.preview

Shows what other rules would do, without saving them.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `UpdatePreview`

| Input | Type | Required | Notes |
|---|---|---|---|
| `small` | `"auto" \| "manual"` | Yes |  |
| `major` | `"auto" \| "manual"` | Yes |  |
| `security` | `boolean` | Yes |  |
| `age` | `0 \| 1 \| 3 \| 7` | Yes |  |
| `window` | `object \| null` | Yes |  |
| `window.from` | `string` | Yes |  |
| `window.to` | `string` | Yes |  |
| `parallel` | `1 \| 3 \| 0` | Yes |  |
| `group` | `boolean` | Yes |  |
| `failure` | `"undo" \| "tell"` | Yes |  |

#### updates.others

Lists other programs that install updates, such as Watchtower.

- **Permission:** `status`
- **Access token:** Yes
- **Returns:** `OtherUpdater[]`

No input.

#### updates.take

Takes over updates from another program.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `from` | `string` | Yes | At most 80 characters |

#### updates.back

Gives updates back to another program.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** `Task`

| Input | Type | Required | Notes |
|---|---|---|---|
| `to` | `string` | Yes | At most 80 characters |

#### updates.prompt

Writes a text about a failed update for an AI agent.

- **Permission:** `status`
- **Access token:** No
- **Returns:** `{ text: string }`

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |

#### updates.mend

Lets the assistant look for a fix for a failed update.

- **Permission:** `updates`
- **Access token:** No
- **Returns:** Nothing

| Input | Type | Required | Notes |
|---|---|---|---|
| `id` | `string` | Yes | At most 300 characters |
