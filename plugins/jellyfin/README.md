# Jellyfin

Who is watching what, the size of every library, what nobody plays, and the jobs of Jellyfin.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8096` |
| API key | *Dashboard*, *API Keys*, *New API Key* |

Every API key of Jellyfin is an administrator key. Jellyfin keeps its keys in a database, so the site cannot read one from the container. Jellyfin 10.9 or newer is needed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Streams | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| Jobs | 1 minute | 1. Cleaning jobs are only shown while they run or after they failed |
| Statistics: movies, series, episodes, albums, songs, books, users | 15 minutes | 2 |
| New items, as events | 15 minutes | 1, the 40 newest. Episodes of one season that arrive on one day are one event |
| Folders with the size and last use of every movie, series and album | Twice a day | 1 for each 200 files and each 500 played items |

A large library is read in parts of one minute with a pause of ten minutes between them. An item was last played when any user played it. Photos have no last use.

A stream is called *Direct play* when Jellyfin only changes the container. When the picture or the sound is converted it is *Transcoding*, with the reason that Jellyfin gives.

## Actions

| Action | What happens |
|---|---|
| Stop a stream | Shows the message on the screen, if there is one, and stops the player. Only for players that allow remote control |
| Run now, stop a job | Starts or stops the scheduled task and follows its progress |
| Scan now | Scans all libraries and measures them again |

Nothing is ever deleted. Movies and series that nobody played for 12 months are listed as unplayed. The number of months is a setting. When Sonarr or Radarr is connected, these show that list and can delete from it.

## Tested with

Jellyfin 12.4.0 and 12.3.0 in containers, on 2027-01-01: direct play, transcoding, pause, music, a stop with a message that reached the player, a library scan. Live television, books and photos are tested with answers in the shape of the API description.

Sources: [API description](https://api.jellyfin.org/openapi/jellyfin-openapi-stable.json), [project](https://jellyfin.org/docs/).
