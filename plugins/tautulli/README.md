# Tautulli

Who is watching what on Plex, what was watched last, and how much.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8181` |
| API key | *Settings*, *Web Interface*, *Show Advanced*, *API* |

Tautulli has one key for everything. In a container the site can read it from `config.ini`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Streams | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| Watch history | 5 minutes | 1, the 25 newest |
| Statistics: plays, hours and active users in 30 days | 30 minutes | 1 |
| Lost connection between Tautulli and Plex, as an issue | 2 minutes | 1 |

When Plex is connected too, each stream is shown once. Both plugins name the Plex server and the number of the session, and the site joins them. What Plex says counts, Tautulli fills in the rest.

## Actions

*Stop* ends a stream, with a message on the screen if there is one. Plex only allows this with Plex Pass. Otherwise the answer is "No Plex Pass subscription".

## Tested with

Tautulli 2.19.2 with Plex 1.43.6 in containers, on 2027-01-01: playing and paused movies and episodes, the history, and both plugins connected together. Transcoding, music and live television are tested with made-up answers, because this Plex had no account.

Source: [API reference](https://github.com/Tautulli/Tautulli/wiki/Tautulli-API-Reference).
