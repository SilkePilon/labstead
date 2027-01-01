# Umami

How many people visit each website today, who is there now, where they come from, and the most viewed pages.

## Connect

| Field | Value |
|---|---|
| Address | The page of Umami, for example `http://192.0.2.10:3000` |
| User, password | A user of Umami |

Make an own user with View only. Such a user only sees the websites of its teams, so create a team with the websites and this user. A user with two-factor login cannot sign in, because it would need a new code each time.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Site | 5 minutes | 3 for each website: the numbers of today, countries and pages |
| Site, who is there now | 1 minute | 1 for each website |

- Today starts at midnight UTC.
- At most 200 websites are read.
- Countries are only known when Umami can find them, behind a proxy for example with the header of Cloudflare.
- Nothing about single visitors is read.

## Actions

None.

## Tested with

Umami 3.5.1 and 2.19.0 in containers on 2027-01-01, with two websites, visits from two countries, an administrator, and a user that only sees a team. Umami Cloud uses API keys and another address, and is not supported yet.

Sources: [API](https://umami.is/docs/api), [source code](https://github.com/umami-software/umami/tree/master/src/app/api).
