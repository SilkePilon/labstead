# Emby

Who is watching what, the size of every library, what nobody plays, and the jobs of Emby.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8096` |
| API key | *Manage Emby Server*, *API Keys*, *New API Key* |

Every API key of Emby is an administrator key. Emby keeps its keys in a database, so the site cannot read one from the container. Emby 4.7 or newer is needed.

## What it reads

The same as the plugin for [Jellyfin](../jellyfin/README.md#what-it-reads), with the same requests: streams, jobs, statistics, new items, and folders with the size and last use of every movie, series and album. Jobs that Emby hides are left out.

## Actions

| Action | What happens |
|---|---|
| Stop a stream | Shows the message on the screen, if there is one, and stops the player. Only for players that allow remote control |
| Run now, stop a job | Starts or stops the scheduled task and follows its progress |
| Scan now | Scans all libraries and measures them again |

Nothing is ever deleted.

## Tested with

Emby 4.10.3.0 in a container, on 2027-01-01: direct play, transcoding, pause, music, a stop with a message that reached the player, a library scan. Live television is tested with answers in the shape of the API description.

Sources: [API](https://dev.emby.media/doc/restapi/index.html), and the description that the server has at `/openapi.json`.
