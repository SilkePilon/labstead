# SABnzbd

The queue, failed downloads and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| API key | *Config*, *General*, *API Key* under *Security* |

The key can be read from `/config/sabnzbd.ini`. SABnzbd only answers to names in `host_whitelist`, and the plugin says so when the name is missing there.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 2: the first 100 of the queue and the 20 newest of the history |
| Folder, disk and limit | 2 minutes | 2 |

Finished downloads are shown for a day. A download that a library manager such as Sonarr shows with a problem is left to that plugin, so it is not listed twice.

## Actions

Pause, resume, retry and remove, with or without files. Pause and resume all. SABnzbd has no slow mode, so *Slow down* sets the speed from the settings of this plugin and *Full speed* puts the old limit back.

## Tested with

- SABnzbd 5.2.1 in a container with a small news server made for the test: a running, a waiting, a failed and a finished download, pause, resume, slow down and limits, a wrong key.
- Retry and remove are tested with composed answers.

`pnpm exec vitest run sabnzbd` in `plugins` uses recorded answers.

Source: [SABnzbd API](https://sabnzbd.org/wiki/configuration/5.0/api).
