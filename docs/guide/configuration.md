# Configuration

Nothing has to be set to start. Most settings are in the site. They can also be read and changed as one file, `homelab.yaml`. Only what the program needs before it starts is a variable.

## Variables

| Variable | Default | What it does |
|---|---|---|
| `LABSTEAD_PORT` | `7456` | Port |
| `LABSTEAD_HOST` | every address | Address to listen on. `127.0.0.1` only allows this machine |
| `LABSTEAD_URL` | | Address people open, such as `https://labstead.home.example`. Used in invites, and needed when a proxy does not pass the name on |
| `LABSTEAD_PROXIES` | private addresses | Proxies whose headers are trusted, as addresses or ranges with commas in between. `none` trusts nobody |
| `LABSTEAD_DATA` | `/data` | Data folder. Outside a container it is `.data` in the folder of the program |
| `LABSTEAD_SECRET` | a key file | Protects stored keys and passwords. At least 16 characters |
| `LABSTEAD_LOG` | `info` | `debug`, `info`, `warn` or `error` |
| `LABSTEAD_READ_ONLY` | `off` | Only looks: no actions, no updates and no changes, for anybody, also not through Git. For trying it out |
| `LABSTEAD_OFFLINE` | `off` | No connections to the internet: no check for updates, no logos |
| `LABSTEAD_LOGOS` | `on` | Downloads logos that are not included from [Dashboard Icons](https://github.com/homarr-labs/dashboard-icons) |
| `LABSTEAD_DEMO` | `off` | Shows a made-up home without signing in. `on` is a home with Docker, `cluster` is a home with Kubernetes. Uses its own database, which is emptied at every start |
| `LABSTEAD_SITE` | included | Folder with the files of the site. Only for development |
| `LABSTEAD_KUBECONFIG` | | Path of a kubeconfig file, for a site that runs outside of the cluster |
| `DOCKER_HOST` | the socket | Another address of Docker, such as `tcp://docker:2375` |
| `TZ` | `UTC` | Time zone of the log, and of the site until the first account is made |
| `PUID`, `PGID` | `1000` | User and group that own the data folder. Only in the container |

Every variable that starts with `LABSTEAD_` can also be read from a file, for example for Docker secrets. Put `_FILE` behind the name and give the path:

```yaml
services:
  labstead:
    environment:
      LABSTEAD_SECRET_FILE: /run/secrets/labstead
    secrets:
      - labstead

secrets:
  labstead:
    file: ./secret.txt
```

With a wrong value the program does not start, and says which variable is wrong. An unknown name that starts with `LABSTEAD_` gives a warning in the log.

## homelab.yaml

The file holds the settings, plugins and pages. Open it in the settings under **File**. Change it there, or paste one from somewhere else. It is not a file in the data folder.

- Passwords and keys are never in it.
- A mistake is shown with its line number, and then nothing is changed.
- Comments stay.
- A part that is left out does not change. Within `names`, `plugins` and `pages`, an entry that is left out is removed or switched off.

```yaml
name: Home
assistant: off
save_changes: directly
metrics: off
website_icons: on

units:
  temperature: celsius
  time: 24-hour
  time_zone: Europe/Amsterdam
  currency: €
  energy_price: 0.26

look:
  accent: "#a8c8ff"
  background: glow
  health_light: on
  size: 100
  corners: round
  motion: on

attention:
  disk_above: 85
  temperature_above: 80
  volume_full_within: 8
  quiet_hours: 23:00 to 07:00
  send_to: push, ntfy

names:
  jellyfin: Movies
  machine/mini: Server

plugins:
  - docker
  - jellyfin (every 60s, keep 90 days)

pages:
  home: automatic
  hallway:
    name: Hallway
    icon: door
    widgets:
      - lights
      - cpu small "Processor"
      - uptime large
      - widget: memory
        warn: 80
```

### General

| Setting | Values |
|---|---|
| `name` | Name of the site, at most 30 characters |
| `assistant` | `on` or `off`. Off removes every trace of AI from the site. With more settings it is a group: `state`, `model`, `fast_model`, `access` (`read only`, `require approval`, `full access`), `investigate` and `monthly_limit` |
| `save_changes` | How changes to apps are saved: `directly`, `commit` or `pull request` |
| `metrics` | `on` or `off`. Serves numbers for [Prometheus](../develop/api.md#prometheus) |
| `website_icons` | `on` or `off`. Gets a [logo from the website of an app](pages.md#logos) that has none |

### units

| Setting | Values |
|---|---|
| `temperature` | `celsius` or `fahrenheit` |
| `time` | `24-hour` or `12-hour` |
| `time_zone` | A name such as `Europe/Amsterdam` |
| `currency` | A sign, at most 4 characters |
| `energy_price` | Price per kWh |

### look

| Setting | Values |
|---|---|
| `accent` | A color such as `"#a8c8ff"`, with quotes |
| `background` | `glow`, `soft` or `off` |
| `health_light` | `on` or `off`. The background shows the health of the lab |
| `size` | `90`, `100`, `110` or `125` percent |
| `corners` | `round`, `small` or `none` |
| `motion` | `on` or `off` |

### attention

When something needs attention. `off` turns a limit off.

| Setting | Default | Unit |
|---|---|---|
| `disk_above` | `85` | Percent used |
| `memory_above` | `90` | Percent used |
| `volume_above` | `90` | Percent used |
| `quota_above` | `80` | Percent of a plan or service |
| `temperature_above` | `80` | Degrees Celsius, of a machine |
| `disk_temperature_above` | `70` | Degrees Celsius |
| `disk_life_below` | `20` | Percent of its life left |
| `volume_full_within` | `8` | Weeks |
| `restarts_above` | `3` | Restarts of one app |
| `unused_data_above` | `250` | GB |
| `unused_after` | `30` | Days without a visit to a public address |
| `battery_below` | `20` | Percent, of devices in the house |
| `certificate_within` | `14` | Days until it expires |
| `failed_jobs` | `on` | |
| `updates` | `on` | |
| `quiet_hours` | `off` | Hours such as `23:00 to 07:00` |
| `send_to` | `push` | Alert channels with commas in between, or `off` |

Push messages go to every browser that turned them on, in the settings under **Alerts**. They need HTTPS. On an iPhone or iPad the site has to be on the home screen first. The message goes through the push service of the browser, encrypted so that the service cannot read it. During quiet hours nothing is sent, and what is still open afterwards follows then.

### names

An own name, with a logo between brackets when needed. `hidden` hides the item, and the logo `website-icon` is the icon of its website.

```yaml
names:
  jellyfin: Movies (plex)
  old-app: (hidden)
  machine/mini: Server
```

### plugins

Plugins in this list are on, all others are off. Options go between brackets:

| Option | Meaning |
|---|---|
| `every 60s` | Refresh interval, at least 5 seconds |
| `keep 90 days` | Days of history |
| `updates auto` | `auto`, `ask` or `off` |
| `alerts off` | `on` or `off` |

Addresses and keys of connections are not in the file.

### pages

`automatic` lets the site build the page and keep it full. Otherwise a page has a `name`, an `icon` and `widgets`.

A widget is its name, then an optional size (`small` or `large`, without it medium) and a title in quotes. `cpu:mini` chooses where the numbers come from. Use `widget:` with `source`, `style`, `size`, `title`, `warn` and `options` for more.

### updates

The rules for updates, when they were changed.

| Setting under `rules` | Values |
|---|---|
| `small`, `major` | `auto` or `manual`, for small and large updates |
| `security` | `true` installs security fixes without waiting |
| `age` | `0`, `1`, `3` or `7` days to wait after a release |
| `window` | `from` and `to`, such as `"02:00"` and `"05:00"`, or `null` |
| `parallel` | `1`, `3`, or `0` for no limit |
| `group` | `true` installs updates that belong together at once |
| `failure` | `undo` rolls back, `tell` only reports |

## Data folder

| File | What |
|---|---|
| `labstead.db` | Accounts, settings, connections and history. Next to it are `-wal` and `-shm` files while the program runs |
| `secret.key` | Protects the stored keys and passwords. Not there when `LABSTEAD_SECRET` is set |
| `logos/` | Downloaded logos, and icons from the websites of apps |
| `plugins/`, `active/` | Plugins that were added |

The folder has to be on a volume or a folder of the machine. When it is not, the log and the first screen say so, because everything is then lost when the container is replaced.

Only the user of the program should be able to read it. Whoever has both `labstead.db` and `secret.key` can read every stored key.

Without `secret.key`, or with another `LABSTEAD_SECRET`, the site still starts. Keys of connections then have to be entered again, and everyone has to sign in again.

An older version does not start with the data of a newer one. It says which version is needed, and changes nothing.

## Moving to another machine

1. Stop Labstead on the old machine: `docker compose down`. The database is only complete after a clean stop.
2. Copy the folder with `compose.yaml` and `data` to the new machine. Keep the owner of the files: `sudo rsync -a labstead/ new-machine:labstead/`.
3. Start it there: `docker compose up -d`.
4. Point the name of the site to the new machine.

Accounts, passkeys, keys, pages and history come along. Passkeys keep working as long as the name of the site stays the same. When `LABSTEAD_SECRET` is set, take it along too.

Do not run both at once. They would both install updates and send alerts.

On Kubernetes, scale the deployment to 0, copy the contents of the volume, and start the new one.
