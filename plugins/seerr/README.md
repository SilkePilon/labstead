# Seerr

Requests for movies and series, and problems that people reported. The plugin works with Seerr, Jellyseerr and Overseerr, because they have the same API.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:5055` |
| API key | *Settings*, *General*, *API Key* |

The key acts as the owner. It only works after the first setup in the browser. When the app runs in a container the key can be read from `settings.json` or `API_KEY`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Requests | 1 minute | 2: up to 50 that wait and the 20 newest. 1 more for every title that is seen for the first time |
| Number of requests | 15 minutes | 1 |
| Reported problems, as issues | 5 minutes | 1 |

The list of requests has no titles, so the plugin asks for each title once and keeps it.

## Actions

Approve and decline a request, add a failed one again, resolve a reported problem. Seerr cannot pass on a reason for declining, so a typed reason is not used.

## Tested with

- Seerr 3.5.2 in a container: every reading, approve, decline and resolve. Seerr 3.5.1: reading.
- Overseerr 1.35.0 in a container, with its setup written into the database, because it needs a Plex account: reading, approve and decline.
- Adding a failed request again is tested with composed answers. Jellyseerr is not tested, it is the older name of Seerr.

`pnpm exec vitest run seerr` in `plugins` uses recorded answers of both.

Sources: [Seerr API](https://github.com/seerr-team/seerr/blob/HEAD/seerr-api.yml), [Overseerr API](https://github.com/sct/overseerr/blob/HEAD/overseerr-api.yml).
