# Tracearr

Who is watching what on Plex, Jellyfin and Emby, what was watched last, and broken rules of Tracearr.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3000` |
| API key | *Settings*, *General*, *Public API*, *Generate Key* |

Tracearr has one kind of key, which can also stop streams. It keeps the key in its database, so the site cannot read it from the container. Tracearr 1.4.6 or newer is needed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Streams | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| Broken rules and media servers that Tracearr cannot reach, as issues | 2 minutes | 2 |
| Watch history | 5 minutes | 1, the 30 newest |
| Statistics: plays in 30 days and users | 15 minutes | 1 |

When the media server is connected too, each stream is shown once. Tracearr does not tell the id of a session, so the plugin compares title, episode, user and device. A stream that only Tracearr shows appears 10 seconds after it started.

Broken rules are shown until they are acknowledged in Tracearr, for at most 30 days. Rules of low severity are left out.

## Actions

*Stop* ends a stream, with a message on the screen. With Plex this needs Plex Pass.

## Tested with

Tracearr 3.5.0 with Jellyfin 12.4.0 in containers, on 2027-01-01: playing and paused movies, the history, a stop with a message that reached the player, and Jellyfin, Jellystat and Tracearr connected together. Broken rules, a server that is gone, series and transcoding are tested with made-up answers.

Source: [public API](https://github.com/connorgallopo/Tracearr/blob/HEAD/apps/server/src/routes/public.openapi.ts).
