# qBittorrent

Torrents with their progress, speed and problems, the ratio and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| Username and password | *Tools*, *Options*, *Web UI*, *Authentication* |
| API key | Instead of the password. It exists since version 5.2 and only after somebody made it in the same window |

The first password of a container is random, changes at every start and is only in its log, so set an own one. A network that may skip the sign-in needs no password. When an API key exists in `/config/qBittorrent/qBittorrent.conf` it can be read from the container.

With another port outside the container than inside, qBittorrent refuses requests because of the `Host` header. The plugin then names the usual inside port 8080.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 2: the 100 least complete torrents, and the 20 newest finished ones |
| Folder, free space, ratio and limit | 2 minutes | 2. Of the long list with all torrents only the start is read |

Finished torrents are shown for a day. A running torrent without peers that did nothing for 10 minutes has the problem *No seeders*. A download that a library manager such as Sonarr shows with a problem is left to that plugin, so it is not listed twice.

## Actions

Pause, resume and remove, with or without files. Pause and resume all. Slow down uses the *Alternative Rate Limits* of qBittorrent, which are 10 KiB/s until they are changed there. Set speed limits changes the normal limits.

## Tested with

- qBittorrent 5.3.2 and 5.3.1 in containers: every reading, a wrong password, pause, resume, slow down and remove through Sonarr, Radarr and Lidarr.
- The words of version 4 (*pause*, *resume*) and the `Host` header are tested with composed answers.

`pnpm exec vitest run qbittorrent` in `plugins` uses recorded answers.

Source: [Web API](https://github.com/qbittorrent/qBittorrent/wiki/WebUI-API-(qBittorrent-5.0)).
