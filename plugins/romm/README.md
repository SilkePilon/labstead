# RomM

The number of games, platforms and saves, the storage they use, and the scans of the library. It never reads names or covers of games.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| API token | From *Client API Tokens* in the menu of the account |

| Permission | For |
|---|---|
| `roms.read` | The statistics |
| `tasks.run` | To see and start scans. Optional, and only an admin has it |

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: games, platforms, saves, storage used | 15 minutes | 1 |
| Jobs: the scan, and scheduled jobs that are on | 1 minute | 2 |

RomM has many small jobs that clean up after itself. They are left out.

## Actions

*Run now* starts a quick scan of the whole library, or the chosen job.

## Tested with

RomM 5.5.2 with PostgreSQL in a container without internet, on 2027-01-01: both kinds of token, a wrong one, four made-up games, a running scan and starting a scan. Failed scans and other scheduled jobs are tested with made-up answers.

Sources: [API](https://docs.romm.app/latest/developers/api-reference/), [tasks](https://github.com/rommapp/romm/blob/HEAD/backend/endpoints/tasks.py).
