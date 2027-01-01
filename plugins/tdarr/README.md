# Tdarr

Which media files are converted on which node, the queues, saved space and failed files.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8265` |
| API key | Only when Tdarr has a login: *Tools*, *API Keys* |

In a container with `seededApiKey` the site can read the key from that variable. Tdarr has one kind of key.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Files that are converted or checked, with progress, time left, speed and expected size, and both queues as jobs | 10 seconds while somebody looks at the site | 3 |
| Statistics: saved space, conversions, files. Failed conversions and health checks as issues | 5 minutes | 1, and 1 for each kind of failure |

## Actions

| Action | What happens |
|---|---|
| The switch of the queue | Pauses all nodes. A node finishes the file it is working on. Turning it on also resumes nodes that were paused one by one |
| Cancel conversion | Stops the file that is converted |

## Tested with

Tdarr 3.14.00 in a container, on 2027-01-01: workers that had just started, both queues, pause, resume and cancel. The container had no internet, and its node needs it before the first conversion. So progress, time left, speed, expected size, saved space and failed files are only tested with made-up answers. A Tdarr with a login was not tested.

Source: [API](https://docs.tdarr.io/docs/api), with the definitions in *Tools*, *API Docs* of Tdarr itself.
