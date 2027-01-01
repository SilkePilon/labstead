# Radarr

The queue, missing and upcoming movies, the size of every movie and problems of Radarr.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:7878`. A URL base such as `/radarr` belongs to it |
| API key | *Settings*, *General*, *API Key* under *Security* |

Radarr has one key, and it allows everything. When the app runs in a container the key can be read from `/config/config.xml` or `RADARR__AUTH__APIKEY`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 30 seconds | 1, at most 200 items |
| Missing movies, also those below the wanted quality | 15 minutes | 2, the 50 newest of each. The total is a statistic |
| Upcoming releases, 60 days | 30 minutes | 1 |
| Health warnings, as issues | 5 minutes | 1. The message about a new version is left out, because updates are shown elsewhere |
| History, as events | 5 minutes | 1, the 50 newest lines |
| Movies, folders and statistics | 1 hour | 1. The list is read piece by piece, so a large library needs little memory |

A download that a connected download client also shows is left to that client, unless Radarr needs help with it.

## Actions

| Action | What happens |
|---|---|
| Confirm a download | Imports the files with the match that Radarr found, or with the movie that was searched |
| Find another | Removes the download and its files, blocks the release and searches again |
| Block release | Removes the download and its files and never takes this release again |
| Remove | Takes it out of the queue. The download client keeps it, unless *Delete files* is on |
| Search again | Asks all indexers. The best approved release is added. When there is only another quality, the item says which one |
| Accept | Adds the release in that other quality |
| Skip | Stops monitoring the movie |
| Search missing | Starts the search for everything that is missing |
| Delete unplayed movies | Deletes them with their files. They can be added and downloaded again |

## Unused data

With a connected media server that knows what was played, a movie counts as unused when nobody played it and nothing was added to it for 12 months. The number of months is a setting. Before deleting, both lists are read again. Something that was played in the meantime stays.

## Tested with

- Radarr 7.1.2.11103 and 7.0.3.10918 in containers, with a real qBittorrent and a small Torznab indexer made for the test: every reading, search, accept, confirm, find another, remove and skip. Block release and the deletion of unplayed movies are tested with recorded answers.
- A library of 5,000 movies, a list of 17 MB, takes 3.3 seconds.
- Older versions with API v3 (Radarr 3 to 6) are not tested.

`pnpm exec vitest run radarr` in `plugins` uses recorded answers of 7.1.2.11103.

Sources: [Radarr API](https://github.com/Radarr/Radarr/blob/HEAD/src/Radarr.Api.V3/openapi.json), [project](https://wiki.servarr.com/radarr).
