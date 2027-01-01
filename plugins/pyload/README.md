# pyLoad

Packages in the queue with their progress and errors, and the free space.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8000` |
| API key | *Settings*, *Users*, the menu of the user, *Manage API Keys*, *Generate* |

API keys need a recent build of pyLoad 0.5.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 15 seconds | 3: the packages, the running files and if everything is paused |
| Folder, free space and limit | 2 minutes | 5 small ones |

pyLoad tells the free space but not the size of the disk.

## Actions

Retry and remove a package. Pause, resume and slow down work for everything at once, because pyLoad cannot pause one package. Removing a package leaves its files on the disk.

## Tested with

- pyLoad 0.5.0 in a container with a running and a failed download: every reading and every action.

`pnpm exec vitest run pyload` in `plugins` uses recorded answers.

Source: [API description](https://github.com/pyload/pyload/blob/HEAD/openapi-generator/openapi.json).
