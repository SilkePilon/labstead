# Vikunja

Tasks that are due today and tasks that are overdue.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3456` |
| API token | From *Settings*, *API Tokens* |

A token needs *Read All* for *Tasks* and for *Projects*. Completing tasks also needs *Read One* and *Update* for *Tasks*. Every token has an end date, so choose one far away.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: due, overdue | 2 minutes | 1 for every 50 tasks, at most 4 |
| To-dos: the number of overdue tasks and of tasks for today | 2 minutes | The same ones |
| To-dos with titles: every task with its project | 2 minutes | 1 more |

Titles are off at first, because tasks can be personal. The setting *Titles of tasks* turns them on. The setting *Days ahead* also shows tasks of the next days. Tasks without a date are not shown.

## Actions

*Complete* works with titles on. Vikunja clears every field that is missing in a change, so the plugin reads the task first and sends it back complete. A task that repeats moves to its next date.

## Tested with

Vikunja 2.9.1 with SQLite in a container without internet, on 2027-01-01: tasks that are overdue, for today, later and without a date, completing a normal and a repeating one, and a wrong token. The path of versions before 2.0 is tested with made-up answers.

Sources: [API](https://github.com/go-vikunja/vikunja/blob/main/pkg/swagger/swagger.json), [filters](https://vikunja.io/docs/filters/), [API tokens](https://vikunja.io/docs/api-tokens/).
