# Ombi

Requests for movies, series and music.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3579`. A base URL belongs to it |
| API key | *Settings*, *Configuration*, *General*, *Api Key* |

Ombi has one key, and it allows everything. When the app runs in a container with SQLite the key can be read from `/config/OmbiSettings.db`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Requests | 1 minute | 3: the 50 newest movies, series and albums |
| Number of requests | 15 minutes | 1 |

## Actions

Approve and decline a request. The reason for declining is saved in Ombi.

## Tested with

- Ombi 4.53.10 in a container: every reading, approve a movie and a series, decline a movie with a reason.
- Albums are tested with composed answers. Ombi 3 has other paths and does not work.

`pnpm exec vitest run ombi` in `plugins` uses recorded answers of that version.

Sources: [API information](https://docs.ombi.app/info/api-information/), and the description that Ombi serves at `/swagger`.
