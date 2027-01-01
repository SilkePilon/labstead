# Linkwarden

The number of links and collections, and how many pages still wait to be saved. It never shows titles, addresses or names of collections.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3000` |
| Access token | From *Settings*, *Access Tokens* |

A token can do everything its account can do, because Linkwarden has no tokens that only read. Linkwarden only tells its first account, the administrator, about the queue. With another account the job is missing.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: links, collections | 10 minutes | 1 |
| Job: saving of pages, with the number that wait and that failed | 5 minutes | 1 |

The job fails when pages wait and none was handled for 1 hour. A page that cannot be saved counts under *Failed*. That happens with links that no longer work, but also with sites that block it.

## Tested with

Linkwarden 2.18.0 with PostgreSQL 17 in containers without internet, on 2027-01-01: links that could not be saved, the token of the administrator and a wrong one. A queue that hangs and another account are tested with made-up answers.

Sources: [API](https://docs.linkwarden.app/api/api-introduction), [queue](https://github.com/linkwarden/linkwarden/blob/main/apps/web/lib/api/controllers/worker/getWorkerStats.ts).
