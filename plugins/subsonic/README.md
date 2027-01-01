# Subsonic

For music servers that speak the Subsonic API, such as Airsonic, Gonic, LMS, Ampache, Funkwhale and Supysonic. Navidrome has [its own plugin](../navidrome/README.md), which shows more.

## Connect

| Field | Value |
|---|---|
| Address | The address of the server, for example `http://192.0.2.10:4040`, without `/rest` |
| User name and password | Any account. An admin account can also scan the library and count all users |

The password never travels. The site sends a hash of the password and a random text, as version 1.13 and newer of the API want it. Servers that only know the old way do not work.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Songs that play now | 5 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| The library scan, as a job | 1 minute | 1 |
| New albums, as events | 15 minutes | 1, the 20 newest |
| Statistics: songs, albums, artists, users | 1 hour | 3 |

The API has no sizes of folders. Airsonic counts files and folders together, so the number of songs is only shown for servers with the OpenSubsonic extensions.

## Actions

*Run now* looks for new music and follows the scan. The API cannot stop a stream.

## Tested with

Airsonic Advanced from linuxserver.io and Navidrome 0.66.0 in containers, on 2027-01-01: signing in, a wrong password, a song that plays and is converted, counts and a scan. Gonic, LMS, Ampache, Funkwhale and Supysonic are not tested.

Sources: [Subsonic API](https://opensubsonic.netlify.app/docs/api-reference/), [original description](https://www.subsonic.org/pages/api.jsp).
