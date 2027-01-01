# linkding

The number of links that are unread, saved and archived. It never shows titles, addresses or tags of links.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:9090` |
| API token | From *Settings*, *Integrations* |

A token can do everything its account can do, because linkding has no tokens that only read. An account that is not an administrator is enough, but it only sees its own links.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: unread, bookmarks, archived | 10 minutes | 3, each with one link in the answer |

## What is missing

linkding does not check if links still work, and its API does not tell about tasks in the background.

## Tested with

linkding 1.47.0 in a container without internet, on 2027-01-01: unread and read links, an empty archive and a wrong token.

Source: [API](https://linkding.link/api/).
