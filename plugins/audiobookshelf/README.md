# Audiobookshelf

Who is listening to what, hours listened, the size of every library and missing books of Audiobookshelf.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:13378` |
| API key | *Settings*, *API Keys*, *Add API Key*, for an admin |

Only an admin can see who is listening, so the key has to belong to one. Audiobookshelf shows a key only once and stores no copy, so the site cannot read it from the container.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Books and podcasts that play now | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| The scan of each library, as a job | 1 minute | 2 |
| Statistics: books, podcasts, authors, users | 15 minutes | 2, and 1 for each library |
| Hours listened in the last 30 days, by everyone | 1 hour | 1 for each 200 sessions |
| Books whose files are gone or cannot be read, as one issue for each library | 15 minutes | 1, and 1 for each library |
| New books, as events | 15 minutes | 1, and 1 for each library |
| Folders with the size and last use of every book | Twice a day | 1 for each 500 books, and 1 for each user |

Players report every 10 to 20 seconds, but never say that they are paused. A player that was quiet for two minutes is no longer shown.

## Actions

*Run now* and *Scan now* scan one library and follow the scan. A stream cannot be stopped from outside, because Audiobookshelf cannot tell a player to stop.

Books that nobody opened for 12 months are listed as unplayed. The number of months is a setting.

## Tested with

Audiobookshelf 3.0.1 in a container, on 2027-01-01: a session that plays, hours listened, a scan, a book whose files were deleted. Podcasts and transcoding are tested with made-up answers.

Sources: [API keys](https://www.audiobookshelf.org/guides/api-keys/), [server routes](https://github.com/advplyr/audiobookshelf/blob/HEAD/server/routers/ApiRouter.js).
