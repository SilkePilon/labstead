# Jellystat

Who is watching what on Jellyfin or Emby, what was watched last, how much, and the sync jobs of Jellystat.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3000` |
| API key | *Settings*, *API Keys*, *Add Key* |

Jellystat has one kind of key. It keeps the keys in its database, so the site cannot read one from the container.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Streams | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| Watch history | 5 minutes | 1, the 25 newest |
| Sync jobs | 5 minutes | 2 |
| Statistics: plays and hours in 30 days | 30 minutes | 1 |

When Jellyfin or Emby is connected too, each stream is shown once. What the media server says counts.

## Actions

*Run now* starts the sync of all libraries or only of new items, and waits for the end. A stream can only be stopped with the connection to Jellyfin or Emby itself.

## Tested with

Jellystat 1.1.12 with Jellyfin 12.4.0 in containers, on 2027-01-01: playing and paused movies, the history, a sync. Episodes, transcoding and a failed sync are tested with made-up answers. The project was archived by its maker, so no new versions are expected.

Source: [API description](https://github.com/CyferShepard/Jellystat/blob/HEAD/backend/swagger.json).
