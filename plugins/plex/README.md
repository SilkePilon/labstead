# Plex

Who is watching what, the size of every library, what nobody plays, and library scans of Plex.

## Connect

| Field | Value |
|---|---|
| Address | The address of the server, for example `http://192.0.2.10:32400` |
| Plex token | Filled in by *Sign in with Plex*, or copied from the address of *View XML* |

*Sign in with Plex* shows a code for `plex.tv/link`. Each sign-in gets its own client id, and shows as *Labstead* under *Authorized Devices* in the Plex account, where it can be removed. It has to be the account that owns the server.

Plex has one kind of token, with all rights of the account. In a container the site can read the token of the server from `Preferences.xml`. A server without an owner, and addresses in *List of IP addresses and networks that are allowed without auth*, work without a token.

Only the sign-in talks to `plex.tv`. Everything else goes to the server itself.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Streams | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| Library scans, as jobs | 1 minute | 1, and the settings of the schedule once an hour |
| Statistics: movies, series, episodes, albums, songs, photos | 15 minutes | 1 or 2 for each library, without its content |
| New items, as events | 15 minutes | 1, the 40 newest |
| New version | 6 hours | 2 |
| Folders with the size and last use of every movie, series and album | Twice a day | 1 for each 200 files and each 500 plays |

A large library is read in parts of one minute with a pause of ten minutes between them. Plays of all users of the past three years count.

Plex does not tell why it converts a stream. The site says what is converted: the video format, the quality, the sound or the subtitles. A stream of which only the container changes is *Direct play*.

## Actions

| Action | What happens |
|---|---|
| Stop a stream | Stops the player and shows the message. Plex only allows this with Plex Pass |
| Run now, stop a scan | Scans one library and follows its progress |

Nothing is ever deleted.

## Tested with

Plex Media Server 1.43.6.11212 in a container without an account, on 2027-01-01: libraries, counts, sizes, scans, direct play and pause.

Not tested with the real thing, because that needs an account: signing in, several users, stopping a stream, play history and a new version. Converted streams need codecs that Plex downloads, and the test had no internet. These parts follow the official description and have tests with made-up answers.

Sources: [API description](https://developer.plex.tv/pms/), [python-plexapi](https://github.com/pushingkarmaorg/python-plexapi) for the fields of a converted stream.
