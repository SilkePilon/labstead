# Plugins

A plugin connects one service to the site: a media server, a cluster, a message channel, a lamp. Everything the site shows comes from plugins, also from ours. They have no secret entrance, so a plugin made by someone else can do the same.

A plugin says three things:

- **How to connect.** Which address and key it needs, and where to find them.
- **What it gives.** Apps, machines, streams, sensors and so on.
- **What it can do.** Restart an app, pause ad blocking, install an update.

The smallest one is a single YAML file:

```yaml
id: my-service
name: My service
what: State and version
about: Shows if the service runs.
group: Other
icon: box
connect:
  fields:
    address: { type: address, label: Address }
  test: { get: /health }
collect:
  status:
    every: 30s
    get: /health
    items:
      app:
        id: my-service
        name: My service
        state: .ok | map true=running else=down
```

## What comes for free

A plugin only gives plain data. From that the site makes:

- **Widgets.** Everything that shows apps works with the apps of this plugin.
- **A window for each thing**, with its state, facts, charts and buttons.
- **History** of every number that is marked for it, for two years.
- **Search.**
- **Alerts**, such as "Volume Photos is 91% full", and messages about them.
- **Permissions.** Each person can do what their level allows, and each action can need an approval.
- **Tools for the assistant and for agents**, when those are on.
- **Settings**: refresh interval, days of history, updates and alerts.

## Kinds

Data is always of a kind. These exist, and a plugin can add its own.

| Subject | Kinds |
|---|---|
| General | [job](kinds.md#job), [update](kinds.md#update), [issue](kinds.md#issue), [event](kinds.md#event), [quota](kinds.md#quota), [check](kinds.md#check), [logError](kinds.md#logerror) |
| Apps | [app](kinds.md#app), [stat](kinds.md#stat), [database](kinds.md#database), [workflow](kinds.md#workflow) |
| Machines | [machine](kinds.md#machine), [part](kinds.md#part), [platform](kinds.md#platform), [ups](kinds.md#ups) |
| Storage | [disk](kinds.md#disk), [pool](kinds.md#pool), [volume](kinds.md#volume), [folder](kinds.md#folder), [unused](kinds.md#unused), [syncFolder](kinds.md#syncfolder) |
| Network | [internet](kinds.md#internet), [device](kinds.md#device), [vpn](kinds.md#vpn), [tunnel](kinds.md#tunnel), [adblock](kinds.md#adblock), [certificate](kinds.md#certificate), [signIn](kinds.md#signin), [guard](kinds.md#guard), [threat](kinds.md#threat) |
| Sites | [route](kinds.md#route), [site](kinds.md#site), [post](kinds.md#post) |
| Media | [stream](kinds.md#stream), [download](kinds.md#download), [request](kinds.md#request), [missing](kinds.md#missing), [release](kinds.md#release) |
| Home | [light](kinds.md#light), [sensor](kinds.md#sensor), [scene](kinds.md#scene), [powerMeter](kinds.md#powermeter), [camera](kinds.md#camera), [printer](kinds.md#printer), [grid](kinds.md#grid), [todo](kinds.md#todo) |
| Git | [repo](kinds.md#repo), [change](kinds.md#change), [pullRequest](kinds.md#pullrequest), [build](kinds.md#build), [gitops](kinds.md#gitops), [agent](kinds.md#agent) |

## Where to start

Start with [Write a first plugin](first-plugin.md). It takes ten minutes.

| Page | For |
|---|---|
| [First plugin](first-plugin.md) | From nothing to a working widget |
| [Tools](tools.md) | The commands, and the YAML format |
| [Kinds](kinds.md) | Every kind with its fields, actions and alerts |
| [Values of fields](fields.md) | Units, and mistakes that happen often |
| [Reference](reference.md) | Every part of `definePlugin` and `lab` |
| [Connecting](connect.md) | Keys, guides, sign-in, and finding a service by itself |
| [Widgets and pages](widgets.md) | Widgets from a few lines |
| [Actions and updates](actions-and-updates.md) | Buttons, settings of apps, updates |
| [Testing](testing.md) | Recorded answers and the mock homelab |
| [Publishing](publishing.md) | The rules, and using an own plugin |
| [Limits](limits.md) | What a plugin cannot do |
