# Mealie

What is planned to eat in the next days, how many items are open on each shopping list, and the number of recipes.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:9925` |
| API token | From the profile, *API Tokens* |

A token can do everything its account can do, because Mealie has no tokens that only read. An account without extra rights is enough, as long as it is in the same household.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| To-dos: planned meals of today and the next days. The name of the recipe or note | 10 minutes | 1 |
| To-dos: shopping lists with open items. Only the number, never what is on it | 2 minutes | 2 |
| Statistics: recipes | 1 hour | 1 |

The number of days is a setting, 7 at the start. A list without open items is not shown.

## Tested with

Mealie 3.33.0 in a container without internet, on 2027-01-01: recipes, a planned recipe, a planned note, a list with open items, an empty list and a wrong token.

Source: [API](https://docs.mealie.io/documentation/getting-started/api-usage/), and the description in the program itself under `/docs`.
