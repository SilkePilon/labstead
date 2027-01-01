# autobrr

Filters, added releases and announcement networks that do not work.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:7474` |
| API key | *Settings*, *API keys*, *Add new* |

Newer versions ask what a key may do. *Releases* needs *Read-only*, *Filters* and *IRC* need *Read and write*. With less the rest still works, and the missing actions are switched off.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Filters, as automations | 5 minutes | 1 |
| IRC networks that do not work, as issues | 2 minutes | 1 |
| Added releases, as events, and their numbers | 5 minutes | 2 |

## Actions

Enable and disable a filter, connect a network again.

## Tested with

- autobrr 1.94.0 in a container with two filters, a network that cannot be reached and two releases that were written into the database: every reading and every action, keys with fewer rights.
- Older versions with keys without rights are not tested.

`pnpm exec vitest run autobrr` in `plugins` uses recorded answers.

Sources: [API](https://autobrr.com/api), [routes](https://github.com/autobrr/autobrr/blob/HEAD/internal/http/server.go).
