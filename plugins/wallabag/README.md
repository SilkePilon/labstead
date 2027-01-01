# wallabag

The number of saved articles that are unread and archived, and from version 2.7 how many could not be loaded. It never shows titles or addresses.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| Client ID, client secret | From *API clients management* in the menu of the account |
| User name, password | Of the same account |

wallabag needs all four. There is no key that only reads. This plugin only reads.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: unread, archived, not loaded | 30 minutes | 3 or 4, each with one article in the answer |

## Tested with

wallabag 2.6.19 with SQLite in a container without internet, on 2027-01-01: three articles, a wrong client and a wrong password. Articles that were not loaded are tested with made-up answers, because 2.6 ignores that filter.

Sources: [sign-in](https://doc.wallabag.org/developer/api/oauth/), [articles](https://github.com/wallabag/wallabag/blob/master/src/Controller/Api/EntryRestController.php).
