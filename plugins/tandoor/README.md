# Tandoor Recipes

What is planned to eat in the next days, how many items are open on the shopping list, and the number of recipes.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| Access token | From *Settings*, *API*. Enter `read` under *Scope* |

With the scope `read` the token cannot change anything. It stops working on the day under *Valid Until*.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| To-dos: planned meals of today and the next days. The name of the recipe or note | 10 minutes | 1 |
| To-dos: the shopping list with the number of open items, never what is on it | 2 minutes | 1, and 1 more for every 200 items |
| Statistics: recipes | 1 hour | 1 |

The number of days is a setting, 7 at the start. Items that are postponed in Tandoor do not count. Only the plans and items of the own household are visible.

## Tested with

Tandoor 2.7.12 with SQLite in a container without internet, on 2027-01-01: a planned recipe, a planned note, two items on the list, a read-only token and a wrong one.

Sources: [API in the source code](https://github.com/TandoorRecipes/recipes/blob/develop/cookbook/views/api.py), [access tokens](https://docs.tandoor.dev/features/authentication/).
