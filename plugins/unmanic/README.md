# Unmanic

Which media files are converted now, the queue, and files that failed.

## Connect

Only the address of the web interface is needed, for example `http://192.0.2.10:8888`. Unmanic has no login. Everybody who can open that address can control it.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Files that are converted, with progress, step and worker, and the queue as a job | 10 seconds while somebody looks at the site | 2 |
| The scan of the libraries, as a job | 5 minutes | 2 |
| Statistics: converted files. Failures of the last 7 days as one issue | 5 minutes | 2 |

Unmanic does not tell how much space was saved, or how long a file will take.

## Actions

| Action | What happens |
|---|---|
| Pause, resume | Pauses one worker. The switch of the queue pauses all workers |
| Cancel conversion | Stops the file that is converted. It counts as failed |
| Run now | Scans the libraries for new files |

## Tested with

Unmanic 0.4.1 in a container, on 2027-01-01: conversions with a small own plugin, a failed file, pause, resume and cancel. The scan is tested with a made-up answer.

Source: [API description](https://github.com/Unmanic/unmanic/blob/HEAD/unmanic/webserver/docs/api_schema_v2.json).
