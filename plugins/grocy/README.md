# Grocy

Food that expires soon, missing products, chores and tasks that are due, and shopping lists with open items.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:9283` |
| API key | From the wrench at the top right, *Manage API keys* |

A key can do what its account can do. Grocy has no keys that only read, but an account with few permissions limits it.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| To-dos: chores and tasks that are overdue, for today and for tomorrow | 2 minutes | 2 |
| To-dos: shopping lists with the number of open items, never what is on them | 5 minutes | 2 |
| To-dos: food that expires in the next 5 days or has expired, and the number of missing products. Statistics: expiring, missing | 15 minutes | 2 |

Both numbers of days are settings. Names of food, chores and tasks are shown. Tasks without a date and chores without a schedule are left out.

## Actions

*Complete* tracks a chore as done now, or completes a task. Food and lists are only shown.

## Tested with

Grocy 4.7.1 in a container without internet, on 2027-01-01: food that expires and has expired, a missing product, a chore and a task that were completed, a shopping list and a wrong key.

Source: [API](https://github.com/grocy/grocy/blob/master/grocy.openapi.json).
