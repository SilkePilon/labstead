# NZBGet

The queue, failed downloads and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:6789` |
| Username and password | *Settings*, *Security*, *ControlUsername* and *ControlPassword* |

Both can be read from `/config/nzbget.conf`, or from `NZBGET_USER` and `NZBGET_PASS`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 2, and the history once a minute |
| Folder, disk and limit | 2 minutes | 3 |

A download that a library manager such as Sonarr shows with a problem is left to that plugin, so it is not listed twice. Failed downloads are shown for a week, finished ones for a day.

## Actions

Pause, resume, retry and remove, with or without files. Pause and resume all. NZBGet has no slow mode, so *Slow down* sets the speed from the settings of this plugin and *Full speed* puts the old limit back.

## Tested with

- NZBGet 26.3 in a container with a small news server made for the test: a running, a waiting and a failed download, every action, a wrong password.

`pnpm exec vitest run nzbget` in `plugins` uses recorded answers.

Source: [NZBGet API](https://nzbget.com/documentation/api/).
