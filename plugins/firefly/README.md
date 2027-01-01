# Firefly III

Bills that are due and bills that are overdue. Names of bills and amounts of money are hidden until somebody turns them on.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| Access token | A personal access token, from *OAuth* in the menu of the account |

A token can do everything its account can do, because Firefly III has no tokens that only read. This plugin only reads.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| To-dos and statistics: bills of the last 14 and the next 7 days that are not paid | 1 hour | 1 for every 100 bills, at most 3 |
| Statistics: net worth, one for each currency. Only when it is on | 6 hours | 1, or none |

Firefly III also calls bills subscriptions. A bill is paid when a transaction belongs to it. Bills that are not active are left out. It never reads transactions, and no account has to be loaded.

## Settings

| Setting | At first | What |
|---|---|---|
| Days ahead | 7 | How early a bill is shown |
| Names of bills | Off | Shows every bill on its own. When off, only how many |
| Amounts of money | Off | Shows the net worth and keeps its history |

## What is missing

The API does not tell if an account matches the bank, so that is not shown.

## Tested with

Firefly III 6.7.25 with SQLite in a container without internet, on 2027-01-01: a bill that is due, an overdue one, one that is not active, an account and a missing token. Paid bills and several pages are tested with made-up answers.

Source: [API](https://api-docs.firefly-iii.org/).
