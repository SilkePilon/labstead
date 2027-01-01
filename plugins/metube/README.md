# MeTube

Downloads of videos and music with their progress and errors.

## Connect

Only the address, for example `http://192.0.2.10:8081`. A prefix from `URL_PREFIX` belongs to it. MeTube has no sign-in, so everybody who reaches the address can use it.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 1. Finished ones are shown for a day |

MeTube does not tell the free space.

## Actions

Start a download that waits for it, retry a failed one and remove one. MeTube cannot pause. Files are only deleted when `DELETE_FILE_ON_TRASHCAN` allows it. Older versions have no retry, and the plugin then says so.

## Tested with

- MeTube 2026.12.25 in a container with a running, a waiting and a failed download: every reading and every action.

`pnpm exec vitest run metube` in `plugins` uses recorded answers.

Source: [main.py](https://github.com/alexta69/metube/blob/HEAD/app/main.py).
