# Miniflux

The number of unread articles and feeds, when feeds are read again, and feeds that fail. It never reads titles or articles, and no names of feeds.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| API key | From *Settings*, *API Keys* |

A key can do everything its account can do, because Miniflux has no keys that only read. An account that is not an administrator is enough.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: unread articles | 2 minutes | 1 |
| Statistics: feeds. Job: refresh of feeds, with the last and next time | 10 minutes | 1 |
| Needs attention: feeds that cannot be read | 10 minutes | The same one |

A feed counts as failing after 3 failed tries in a row. Then Miniflux stops reading it by default. Feeds that are turned off are left out.

## Actions

*Run now* reads all feeds again whose next time has come. That is how the API of Miniflux works. It skips feeds that were read a moment ago.

## Tested with

Miniflux 2.3.7 with PostgreSQL 17 in a container without internet, on 2027-01-01: three feeds, one of them broken later on, a wrong key and the refresh.

Sources: [API](https://miniflux.app/docs/api.html), [routes](https://github.com/miniflux/v2/blob/main/internal/api/api.go).
