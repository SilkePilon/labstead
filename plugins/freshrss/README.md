# FreshRSS

The number of unread articles and feeds, and a button that refreshes them. It never reads titles or articles, and no names of feeds.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8087` |
| User name | The name of the account |
| API password | From *Profile*, *External access via API*. It is not the normal password |
| Refresh token | Optional. The *Master authentication token* from *Profile* |

An administrator has to check *Allow API access* once. The API password opens articles and feeds of this account, not the settings. The refresh token can also open all articles of the account, so leave it out when the button is not needed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: unread articles, feeds | 2 minutes | 1 |
| Job: refresh of feeds, only with a token | 1 hour | None after the first |

## Actions

*Run now* refreshes up to 1,000 feeds and waits until FreshRSS is done, at most 10 minutes.

## What is missing

The API of FreshRSS does not tell which feeds fail, and not when they were refreshed by its own schedule. So the job only shows refreshes that were started here. Hidden feeds are not counted.

## Tested with

FreshRSS 1.31.1 in a container without internet, on 2027-01-01: three feeds, a refresh, and a wrong password and token.

Sources: [API](https://freshrss.github.io/FreshRSS/en/developers/06_GoogleReader_API.html), [greader.php](https://github.com/FreshRSS/FreshRSS/blob/edge/p/api/greader.php), [refresh of feeds](https://github.com/FreshRSS/FreshRSS/blob/edge/app/Controllers/feedController.php).
