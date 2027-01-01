# Karakeep

The number of links that are saved, still to read, archived and broken, and a warning when a feed fails or new links hang. It never shows titles, addresses or tags. Karakeep was called Hoarder before.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3000` |
| API key | From *Settings*, *API keys* |

Choose *Limited scopes* with *Read* for *Bookmarks*, *Feeds* and *User account*. With these the key cannot change anything. Older versions only have keys for everything.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: to read, bookmarks, archived | 10 minutes | 1 |
| Needs attention: feeds whose last fetch failed, and links among the 50 newest that wait for more than 1 hour | 10 minutes | 2 |
| Statistics: broken links | 6 hours | 1 for every 100 broken links, at most 5 |

*To read* is everything that is not archived. A link counts as broken when Karakeep could not save it or the page answered with an error. That number needs the search server (Meilisearch) and is missing without it.

## Tested with

Karakeep 0.36.0 with Meilisearch 1.55.0 in containers without internet, on 2027-01-01: a key that only reads, links that could not be saved, a feed that fails, a wrong key, and once without the search server. Links that hang are tested with made-up answers.

Sources: [API](https://docs.karakeep.app/api/karakeep-api), [scopes of keys](https://github.com/karakeep-app/karakeep/blob/main/packages/shared/types/apiKeys.ts), [search](https://github.com/karakeep-app/karakeep/blob/main/packages/trpc/lib/search.ts).
