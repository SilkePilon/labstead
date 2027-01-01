# Readarr

The project is retired. The plugin works with the last version and with forks that kept the API.

The queue, missing and upcoming books, the size of every author and problems of Readarr.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8787`. A URL base such as `/readarr` belongs to it |
| API key | *Settings*, *General*, *API Key* under *Security* |

Readarr has one key, and it allows everything. When the app runs in a container the key can be read from `/config/config.xml` or `READARR__AUTH__APIKEY`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 30 seconds | 1, at most 200 items |
| Missing books, also those below the wanted quality | 15 minutes | 2, the 50 newest of each. The total is a statistic |
| Upcoming releases, 60 days | 30 minutes | 1 |
| Health warnings, as issues | 5 minutes | 1. The message about a new version is left out, because updates are shown elsewhere |
| History, as events | 5 minutes | 1, the 50 newest lines |
| Authors, folders and statistics | 1 hour | 1. The list is read piece by piece, so a large library needs little memory |

A download that a connected download client also shows is left to that client, unless Readarr needs help with it.

## Actions

| Action | What happens |
|---|---|
| Confirm a download | Imports the files with the match that Readarr found, or with the book that was searched |
| Find another | Removes the download and its files, blocks the release and searches again |
| Block release | Removes the download and its files and never takes this release again |
| Remove | Takes it out of the queue. The download client keeps it, unless *Delete files* is on |
| Search again | Asks all indexers. The best approved release is added. When there is only another quality, the item says which one |
| Accept | Adds the release in that other quality |
| Skip | Stops monitoring the book |
| Search missing | Starts the search for everything that is missing |
| Delete unplayed authors | Deletes them with their files. They can be added and downloaded again |

## Unused data

With a connected media server that knows what was played, a author counts as unused when nobody played it and nothing was added to it for 12 months. The number of months is a setting. Before deleting, both lists are read again. Something that was played in the meantime stays.

## Tested with

- Readarr 0.4.18.2805, the last version, in a container with another metadata server, because the official one is gone: every reading and search.
- Confirm reached Readarr, which then refused, because the metadata server does not know the book. So a finished import is not tested.
- Readarr cannot delete the files of several authors at once, so they are deleted one by one. This is tested with recorded answers.

`pnpm exec vitest run readarr` in `plugins` uses recorded answers of 0.4.18.2805.

Sources: [Readarr API](https://github.com/Readarr/Readarr/blob/HEAD/src/Readarr.Api.V1/openapi.json), [project](https://github.com/Readarr/Readarr).
