# Kavita

Who is reading what, new series, files that failed and the scans of Kavita.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:5000` |
| Auth key | *Settings*, *Auth Keys / OPDS*, *New*, signed in as an admin |

Only an admin can see who is reading and which files failed. The list of an account already has a key named `opds`, which works too. Kavita keeps its keys in a database, so the site cannot read one from the container. Kavita 0.8.9 or newer is needed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Comics and books that are read now | 10 seconds while somebody looks at the site, otherwise 30 seconds | 1 |
| The scan of each library, as a job, with its result | 1 minute | 2, and 1 each hour for the time zone |
| Statistics: series, files, users, hours read by everyone. The size of everything as one folder | 15 minutes | 3 |
| Files that failed, as one issue for each reason | 15 minutes | 1 |
| Series with new chapters, as events | 15 minutes | 1, the 20 newest |

A reader counts until 10 minutes after the last page, as in Kavita itself. Kavita does not tell the size of each library or series, so there is one folder for everything.

## Actions

*Run now* scans one library, *Scan now* all of them. Both follow the scan and say why it failed.

## Tested with

Kavita 0.9.2 in a container, on 2027-01-01: a page that was read, a scan, a file that is not a comic. Reading on other devices, a folder that is gone and older versions are tested with made-up answers.

Sources: [API](https://www.kavitareader.com/docs/api/), [API description](https://github.com/Kareadita/Kavita/blob/HEAD/openapi.json).
