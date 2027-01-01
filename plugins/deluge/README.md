# Deluge

Torrents with their progress, speed and problems, and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web page, for example `http://192.0.2.10:8112`. Not the daemon on port 58846 |
| Password | The password of the web page, *Preferences*, *Interface*. The first one is `deluge` |

When the web page is not connected with a daemon, the plugin connects it with the first one it knows.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 1. With more than 500 torrents only the unfinished ones |
| Folder, free space, limit and number of torrents | 2 minutes | 2 |

Deluge tells the free space but not the size of the disk. Finished torrents are shown for a day. A running torrent without peers that did nothing for 10 minutes has the problem *No seeders*. A download that a library manager such as Sonarr shows with a problem is left to that plugin, so it is not listed twice.

## Actions

Pause, resume and remove, with or without files. Pause and resume all. Deluge has no slow mode, so *Slow down* sets the speed from the settings of this plugin and *Full speed* puts the old limit back.

## Tested with

- Deluge 2.2.0 in a container: every reading and every action, a wrong password.
- Deluge 1.3 is not tested.

`pnpm exec vitest run deluge` in `plugins` uses recorded answers.

Sources: [JSON-RPC](https://deluge.readthedocs.io/en/latest/devguide/how-to/curl-jsonrpc.html), [core methods](https://github.com/deluge-torrent/deluge/blob/develop/deluge/core/core.py).
