# slskd

Downloads from Soulseek, one line per folder.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:5030` |
| API key | `SLSKD_API_KEY`, or a key in `slskd.yml` under `web`, `authentication`, `api_keys` |

Both places can be read from the container.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Downloads | 10 seconds | 1, all downloads that were not removed. Finished folders are shown for a day |

## Actions

Retry the failed files of a folder, and remove a folder from the list. slskd cannot pause, and the files stay on the disk.

## Tested with

- slskd 0.26.2 in a container without a Soulseek account: connecting, a wrong key and an empty list.
- Running and failed downloads, retry and remove are tested with answers in the shape of the source code, because real ones need the public Soulseek network.

Sources: [TransfersController](https://github.com/slskd/slskd/blob/HEAD/src/slskd/Transfers/API/Controllers/TransfersController.cs), [configuration](https://github.com/slskd/slskd/blob/master/docs/config.md).
