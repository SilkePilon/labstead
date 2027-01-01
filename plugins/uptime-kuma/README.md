# Uptime Kuma

The checks of Uptime Kuma with their response time, and the certificates it watches.

## Connect

There are three ways. Fill in one of them.

| Way | Fields | Gives |
|---|---|---|
| API key | API key | Checks and the days that are left of certificates. Read only. Paused checks are missing |
| User | User and password | Everything: paused checks, reasons, complete certificates, older history, pause and resume. Changes arrive at once |
| Status page | Status page | The checks on a public page, without a login. It is up to a minute old |

An API key is made under Settings, API Keys. When a user is filled in, the user is used. A user with two-factor login cannot sign in here, because it would need a new code each time.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Check | With a user, as they happen. Otherwise every minute | 1 with a key, 2 with a status page |
| Certificate | The same | None extra |

- A paused check and a check in maintenance are shown as stopped. They do not count as an outage.
- A check that fails but is tried again is shown as starting.
- Groups are left out, because their checks are already there.
- Version 1 gives no number with an API key. Its checks are then known by name and address, so the history starts again after a new name.

## Actions

Pause and resume a check. This needs a user.

## Tested with

Uptime Kuma 2.5.14 and 1.23.17 in containers, on 2027-01-01, each with all three ways, a wrong key and a wrong password. Two-factor login, maintenance and groups are tested with made-up answers in the shape of the source code.

## Missing

Checks cannot be made or changed here. The "Check now" button does not exist in Uptime Kuma.

Sources: [API keys](https://github.com/louislam/uptime-kuma/wiki/API-Keys), [metrics](https://github.com/louislam/uptime-kuma/wiki/Prometheus-Integration), [source code of the socket](https://github.com/louislam/uptime-kuma/blob/master/server/server.js).
