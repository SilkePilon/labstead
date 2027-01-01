# Syncthing

Synced folders with their progress and errors, the devices they are shared with, and conflicts. Names of files are never shown.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8384` |
| API key | From *Actions*, *Settings*, *General*. The site can read it from `config.xml` of a container |

Syncthing has one key for everything. Without a container it only answers on the machine itself until *GUI Listen Address* is changed.

## What it reads

The plugin waits for events of Syncthing and only then reads what changed, so the progress is live without many requests.

| Kind | How often | Requests |
|---|---|---|
| Synced folders: state, size, files, what is left | After an event, and every 5 minutes | 3, and 1 for each folder that changed |
| Devices: online, direct or through a relay, last seen, shared folders | After an event, and every 5 minutes | 4 |
| Needs attention: conflicts in a folder | 5 minutes | 1 |

Syncthing has no list of conflicts. The plugin counts them in the last changes that Syncthing remembers, so conflicts from before its last start are missing. An old one that is solved by hand disappears.

## Actions

| Action | What |
|---|---|
| Sync now | Looks for changes in the folder |
| Pause, Resume | For a folder or a device |

## Tested with

Syncthing 2.2.0, two containers without internet that share two folders, on 2027-01-01: live progress of a file of 30 MB, a real conflict, pausing, resuming, scanning and a wrong key. Errors, relays and devices that are offline are tested with made-up answers.

Sources: [REST API](https://docs.syncthing.net/dev/rest.html), [events](https://docs.syncthing.net/dev/events.html).
