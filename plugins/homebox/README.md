# Homebox

Maintenance that is due, warranties that end soon, and the number of items and locations.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3100` |
| API key | From *Profile*, *API Keys* |

A key can do everything its account can do, because Homebox has no keys that only read. Without a date a key ends after 30 days, so choose one far away.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| To-dos: maintenance of the next 14 days and overdue maintenance. The name and its item | 10 minutes | 1 |
| To-dos: warranties that end in the next 30 days. The name of the item and its location | 1 day | 1, and the export when an item has a warranty |
| Statistics: items, locations | 1 hour | 1 |

Both numbers of days are settings. The API has no list of warranties, so the plugin reads the CSV export once a day and keeps only names, locations and dates. Prices, serial numbers and notes are not kept. Archived and sold items are left out.

## Actions

*Complete* sets the date of completion of maintenance to today. Homebox does not plan the next time by itself.

## Tested with

Homebox 0.27.1 in a container without internet, on 2027-01-01: overdue and planned maintenance, completing it, a warranty and a wrong key. Older versions without API keys do not work.

Source: [API](https://homebox.software/en/api/).
