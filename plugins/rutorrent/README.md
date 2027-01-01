# ruTorrent

Torrents of rTorrent with their progress, speed and problems, and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of ruTorrent, for example `http://192.0.2.10:8080`. A path such as `/rutorrent` belongs to it |
| Username and password | The ones the browser asks for. Empty without a sign-in |

ruTorrent needs its plugin *httprpc*, which is on by default.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 15 seconds | 1, all torrents |
| Folder, disk, limit and number of torrents | 2 minutes | 4 |

After a start ruTorrent does not answer until somebody opens its page. The plugin then opens the page once. Finished torrents are shown for a day. A download that a library manager such as Sonarr shows with a problem is left to that plugin, so it is not listed twice.

## Actions

Pause, resume and remove, with or without files. Files are deleted by the plugin *erasedata* of ruTorrent, a few seconds later. Pause and resume all. ruTorrent has no slow mode, so *Slow down* sets the speed from the settings of this plugin and *Full speed* puts the old limit back.

## Tested with

- ruTorrent 5.3.30 with a real download from another client, and 3.10, both in containers: every reading and every action.
- The sign-in is tested with composed answers.

`pnpm exec vitest run rutorrent` in `plugins` uses recorded answers.

Source: [httprpc](https://github.com/Novik/ruTorrent/wiki/PluginHTTPRPC).
