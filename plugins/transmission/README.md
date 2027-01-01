# Transmission

Torrents with their progress, speed and problems, the ratio and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:9091` |
| Username and password | Empty when Transmission opens without a sign-in |

In the usual containers both are in the variables `USER` and `PASS`, and can be read from there.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 1. All torrents every 5 minutes, in between only the ones that changed |
| Folder, disk, ratio and limit | 2 minutes | 3 |

Finished torrents are shown for a day. A running torrent without peers that did nothing for 10 minutes has the problem *No seeders*. A download that a library manager such as Sonarr shows with a problem is left to that plugin, so it is not listed twice.

## Actions

Pause, resume and remove, with or without files. Pause and resume all. Slow down uses the *Alternative Speed Limits* of Transmission. Set speed limits changes the normal limits.

## Tested with

- Transmission 4.1.5 in a container with a real download from another client: every reading and every action, a wrong password.
- Version 3 has the same calls and is not tested.

`pnpm exec vitest run transmission` in `plugins` uses recorded answers.

Source: [RPC specification](https://github.com/transmission/transmission/blob/main/docs/rpc-spec.md).
