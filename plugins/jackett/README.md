# Jackett

Which indexers are set up and which of them fail.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:9117`. A base path belongs to it |
| Admin password | Only when one is set in *Jackett Configuration* |

The API key of Jackett only searches. The list of indexers is behind the sign-in of the web interface, so the plugin signs in the same way. This works without a password too.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Indexers and their number | 5 minutes | 1, and 2 more every 12 hours to sign in |

Jackett keeps no numbers about searches. An indexer is failing when its last search or test gave an error.

## Actions

Test an indexer.

## Tested with

- Jackett 0.25.388 in a container with one public indexer, without and with an admin password, and with a wrong one.
- A failing indexer is tested with an answer in the shape of the source code.

`pnpm exec vitest run jackett` in `plugins` uses recorded answers of that version.

Sources: [IndexerApiController](https://github.com/Jackett/Jackett/blob/HEAD/src/Jackett.Server/Controllers/IndexerApiController.cs), [WebUIController](https://github.com/Jackett/Jackett/blob/HEAD/src/Jackett.Server/Controllers/UIController.cs).
