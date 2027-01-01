# Komga

The size of every library, new books, files that failed, and the tasks of Komga.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:25600` |
| API key | *My Account*, *API Keys*, *Generate API key*, signed in as an administrator |

Only an administrator can see tasks, sizes and failed files. Komga shows a key only once and stores it encrypted, so the site cannot read it from the container.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| The scan of each library and the tasks that wait, as jobs | 5 minutes, and at once when the number of tasks changes | 1, and one open connection for events |
| Statistics: series, books, users | 15 minutes | 3 |
| Books that cannot be read, books whose files are gone, and library folders that are gone, as issues | 15 minutes | 3 |
| New books, as events | 15 minutes | 1, the 40 newest. Books of one series that arrive on one day are one event |
| Folders with the size of the 100 largest books | 6 hours | 2 for each library |

Komga does not tell an administrator what others are reading, so there are no streams. It also does not tell when a library was last scanned.

## Actions

*Run now* and *Scan now* scan one library and wait until the scan has ended.

## Tested with

Komga 1.30.3 in a container, on 2027-01-01: a library with two series, a file that is not a comic, a deleted file, a scan, the events of tasks. A library folder that is gone is tested with a made-up answer.

Sources: [API description](https://komga.org/docs/openapi/komga-api), [events](https://github.com/gotson/komga/blob/HEAD/komga/src/main/kotlin/org/gotson/komga/interfaces/sse/SseController.kt), [metrics](https://github.com/gotson/komga/blob/HEAD/komga/src/main/kotlin/org/gotson/komga/interfaces/scheduler/MetricsPublisherController.kt).
