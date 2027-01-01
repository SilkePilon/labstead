# Prowlarr

Which indexers work, how often they are searched, how many releases they gave and how fast they answer.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:9696`. A URL base such as `/prowlarr` belongs to it |
| API key | *Settings*, *General*, *API Key* under *Security* |

Prowlarr has one key, and it allows everything. When the app runs in a container the key can be read from `/config/config.xml` or `PROWLARR__AUTH__APIKEY`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Indexers and statistics | 5 minutes | 3: the list, the paused ones and the numbers |
| Health warnings, as issues | 5 minutes | 1 |

*Indexer* is a kind of this plugin and Jackett, because no shared kind fits. Failing means that Prowlarr paused the indexer after a failed search.

## Actions

Test one indexer or all, enable and disable. Enable and disable use the bulk call, which very old versions do not have.

## Tested with

- Prowlarr 3.2.1.5871 in a container with a working, a failing and a disabled Torznab indexer made for the test: every reading and every action.

`pnpm exec vitest run prowlarr` in `plugins` uses recorded answers of that version.

Sources: [Prowlarr API](https://github.com/Prowlarr/Prowlarr/blob/HEAD/src/Prowlarr.Api.V1/openapi.json), [wiki](https://wiki.servarr.com/prowlarr).
