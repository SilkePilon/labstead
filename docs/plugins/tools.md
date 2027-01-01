# Tools for plugins

The kit (`packages/kit`) has everything needed to write a plugin: create it, try it against a real service, test it and check the rules.

Every command starts with `pnpm plugin`. Add `--help` to see all options.

## A new plugin in a minute

```sh
pnpm plugin new jellyfin
pnpm plugin new pool-heater --file
```

The first one makes `plugins/jellyfin/` with code, a README and tests that pass. The second one makes a plugin of one YAML file, without code. That is enough for most services with simple JSON answers.

## Try it against a real service

```sh
pnpm plugin try jellyfin --field address=http://192.0.2.10:8096 --field 'key=$JELLYFIN_KEY'
pnpm plugin try docker --field address=unix:///var/run/docker.sock
```

This runs the plugin in the same sealed box and with the same network rules as the site. It connects, runs every collector once, prints the items and checks every value against its kind.

| Option | What it does |
|---|---|
| `--field name=value` | A field of the connection. `@file` reads a file, `$NAME` reads a variable, so a key does not end up in the history of the shell |
| `--setting name=value` | A setting of the plugin |
| `--watch` | Stays open, runs collectors on their interval and starts again when a file is saved |
| `--only name` | Runs only this collector |
| `--action restart:jellyfin` | Runs an action on an item. Write `restart:part:jellyfin` when the action works on several kinds |
| `--question name` | Asks a question |
| `--input name=value` | A value for the action or question |
| `--logs app:jellyfin` | Reads logs. Add `--follow` to keep reading |
| `--call history.read --args '{...}'` | Calls any other function of the plugin |
| `--full`, `--json` | Shows every field |
| `--any-certificate` | Accepts a certificate that is not trusted |
| `--record file.json` | Saves the answers for [tests](testing.md#recorded-answers), without private data. `--hide name` for more words |

Actions really happen. Use a test service.

Testing with recorded answers is explained in [Testing](testing.md).

## Say who a service is

`connect.test` may answer more than success. Everything is optional.

| Answer | What |
|---|---|
| `name`, `version`, `about` | Shown with the connection |
| `cannot` | Actions and abilities this key does not allow |
| `same` | An id of this one service, such as the id of an engine, cluster or server |

```ts part
connect: {
  test: async (lab) => {
    const info = await lab.get<{ ID: string; Name: string; ServerVersion: string }>('/info');
    return { name: info.Name, version: info.ServerVersion, same: `${info.ID} ${info.Name}` };
  },
},
```

With `same` the site refuses to connect one service twice, for example over its socket and over its address. It then says "Already connected as Docker on mini". Use something that never changes and that no second service has. Ids in files are copied when somebody clones a virtual machine, so add the host name to such an id. Leave `same` out when the service has no id. In a plugin of one file it is a line under `test`: `same: .serverId`.

## Check the rules

```sh
pnpm plugin check jellyfin
pnpm plugin check --links
```

Without a name it checks all plugins. Mistakes have to be fixed before a plugin gets in the catalog, warnings are worth a look. `--links` also opens the links to documentation.

The check looks at short and clear texts, icons and logos that exist, fields and kinds that exist, permissions that fit the action, hosts in `reach` that the code really uses, a guide of 2 to 4 steps, a README, tests, real addresses in fixtures and the size of the bundle.

## Build

```sh
pnpm plugin build
```

Bundles all plugins into `dist/plugins/<id>.json` with the code, the source map, the logo, the README and the description that the site shows. The description is read in a sealed box, so building a plugin of someone else does not run its code on the machine.

`dist/plugins/_file.json` is the runner for plugins of one file.

## A plugin of one file

```yaml
id: pool-heater
name: Pool heater
what: Water temperature
about: Shows the temperature of the water and switches the heater.
group: Home
icon: temp

connect:
  fields:
    address: { type: address }
  test:
    get: /status
    version: .version

kinds:
  heater:
    name: Heater
    plural: Heaters
    what: A heater of a pool
    icon: temp
    group: Home
    facts: [water]
    fields:
      water: { type: temperature, history: true }

collect:
  status:
    every: 30s
    get: /status
    items:
      heater:
        id: pool
        name: Pool
        water: .temperature

actions:
  start:
    name: Start heater
    on: heater
    permission: devices
    post: /heater
    json: { on: true }

widgets:
  - { id: water, what: Temperature of the water, title: Pool, reads: heater.water, shows: [number, line], size: small }
```

`items` names a shared kind, such as `app` or `sensor`, or one from `kinds`. The other parts are the same as in a plugin with code.

### Values

A text that starts with a dot is a place in the answer. Everything else is plain text.

| Example | Result |
|---|---|
| `.system.version` | The value at that place |
| `.disks[0].size` | The first of a list |
| `.["odd name"]` | A name with a space |
| `Panel {.number}` | A text with a value in it |
| `.name or .id` | The first one that has a value |
| `.state \| map up=running else=down` | Another word |
| `.used \| times 1024` | A calculation |
| `.size \| bytes` | The number behind a text such as `1.5 GiB` |

Steps after `|`: `times`, `divide`, `plus`, `minus`, `round`, `percent`, `number`, `text`, `lower`, `upper`, `trim`, `before`, `after`, `replace`, `split`, `join`, `first`, `last`, `count`, `sum`, `highest`, `lowest`, `seconds`, `minutes`, `hours`, `days`, `time`, `bytes`, `is`, `has`, `not`, `default` and `map`. Numbers, dates and yes or no are fitted to the field by themselves.

To make one item for each entry of a list:

```yaml part
items:
  sensor:
    from: .sensors
    where: [.enabled, .kind == temperature]
    id: .id
    name: .label
```

Other values: `$config.name` and `$settings.name`, in lists `$key`, `$index` and `$answer` for the whole answer, and in actions `$item.id` and `$input.name`. In a path they stand between braces: `/lights/{$item.id}`.

Two requests at once:

```yaml part
get:
  now: /api/now
  list: /api/devices
```

The answers are then at `.now` and `.list`. When one request needs the answer of another one, write a plugin with code.

## The demo

`plugins/demo` simulates two homes with every shared kind: a Docker home and a Kubernetes cluster.

```sh
pnpm plugin try demo
pnpm plugin try demo --field home=cluster
```

Set `LABSTEAD_DEMO=1` to start the site with it.
