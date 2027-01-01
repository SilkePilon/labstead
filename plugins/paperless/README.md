# Paperless-ngx

Documents that wait in the inbox, the number of documents, imports and other tasks, and the health of the parts of Paperless. It never reads titles, tags or content of documents.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8000` |
| API token | The token of an account, from *My Profile* |

Make an own account for this site with two permissions: *View* for *GlobalStatistics* and for *SystemMonitoring*. With these it sees numbers, and no document. Only a superuser can start tasks, so the button for that is missing with the small account.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: inbox, documents | 2 minutes | 1 |
| Jobs: imports, mail, training, check of files and others, with the last run and failures of the last 7 days | 1 minute | 1 |
| Needs attention: database, Redis, task worker, search index, check of files. And the free space | 5 minutes | 1 |

The inbox is missing when Paperless has no inbox tag. A job is missing when it did not run for 7 days. An import counts as failed until a later one succeeds. The name of the document is not shown, Paperless has it under *File Tasks*.

## Actions

*Run now* works for the training of suggestions, the check of files and the AI index, with the token of a superuser.

## Tested with

Paperless-ngx 3.5.1 in a container without internet, on 2027-01-01: the small account, a superuser, a wrong token, four imported documents, a broken one, and a check of files. Broken parts are tested with made-up answers. Versions before 3.0 have no summary of tasks, so the jobs are missing there. That is not tested with a real one.

Sources: [API](https://docs.paperless-ngx.com/api/), [permissions](https://docs.paperless-ngx.com/permissions/), [views](https://github.com/paperless-ngx/paperless-ngx/blob/HEAD/src/documents/views.py).
