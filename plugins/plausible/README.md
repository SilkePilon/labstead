# Plausible

How many people visit each website today, who is there now, where they come from, and the most viewed pages.

## Connect

| Field | Value |
|---|---|
| Address | The own Plausible, or `https://plausible.io` |
| Websites | The domains as Plausible shows them, with a comma between them |
| API key | Made under API keys, of the type Stats API. Read only |

The websites have to be entered, because the free version of Plausible has no way to ask for the list. At most 50 are read.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Site | 10 minutes | 3 for each website: the numbers of today, countries and pages |
| Site, who is there now | 3 minutes | 1 for each website |

- Plausible allows 600 requests per hour for a key. This is enough for 15 websites.
- Today is the day in the time zone of each website.
- Nothing about single visitors is read.

## Actions

None.

## Tested with

Plausible Community Edition 3.2.2 in a container on 2027-01-01, with two websites, visits from several addresses, a wrong key and a website of somebody else. The hosted service was not tested. A new website of Plausible shows its first visits after about half a minute.

Sources: [Stats API](https://plausible.io/docs/stats-api), [who is there now](https://plausible.io/docs/stats-api-v1), [source code](https://github.com/plausible/analytics/blob/master/lib/plausible_web/router.ex).
