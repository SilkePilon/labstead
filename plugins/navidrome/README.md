# Navidrome

Who is listening to what, the size of the music library, and new albums of Navidrome.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:4533` |
| User name and password | Any account. An admin account can also scan the library and count all users |

Navidrome has no keys for its whole interface, so the site signs in with the account.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Songs that play now | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| The library scan, as a job | 1 minute | 1 |
| Statistics: songs, albums, artists, users | 15 minutes | 2 |
| New albums, as events | 15 minutes | 1, the 20 newest |
| Folder with the size of every album | Twice a day | 1 for each 500 albums |

Navidrome only tells when an album was last played by the account of the connection. So the last use, and the list of unplayed albums, are only there when Navidrome has one user.

## Actions

*Run now* and *Scan now* look for new music and follow the scan. A stream cannot be stopped from outside, because Navidrome has no way to do that.

## Tested with

Navidrome 0.66.0 in a container, on 2027-01-01: signing in, a wrong password, a song that plays, counts, sizes and a scan. A paused song is tested with a made-up answer.

Sources: [Subsonic API](https://opensubsonic.netlify.app/docs/api-reference/), [playback report](https://opensubsonic.netlify.app/docs/extensions/playbackreport/), [native API of Navidrome](https://github.com/navidrome/navidrome/tree/HEAD/server/nativeapi).
