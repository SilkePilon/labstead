# OpenCloud

The storage of all spaces, their limits, and the number of users. It never reads names of files.

## Connect

| Field | Value |
|---|---|
| Address | The address of OpenCloud, for example `https://cloud.example.com` |
| User name | The account that made the token |
| App token | From *Account*, *Preferences*, *App Tokens* |

A password does not work here, because OpenCloud has basic sign-in off at the start. An app token works always. It can do everything the account can do, and OpenCloud has nothing smaller. Only an admin sees all spaces and the number of users, another account sees its own spaces.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: storage used, spaces, users. A folder with the 50 largest spaces. The limit of every space that has one | 15 minutes | 2 |

## Tested with

OpenCloud 9.3.0 in a container without internet, on 2027-01-01: an app token of the admin, a wrong one, a personal space and a shared one with a limit. An account that is no admin is tested with a made-up answer.

Source: [the Graph API](https://docs.opencloud.eu/docs/dev/server/apis/http/graph/).
