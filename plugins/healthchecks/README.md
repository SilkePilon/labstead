# Healthchecks

Scheduled jobs that report to Healthchecks: if they did so in time, and when the next report is expected.

## Connect

| Field | Value |
|---|---|
| Address | The own server, or `https://healthchecks.io` |
| API key | Made in the settings of a project, under API Access |

The read-only key is enough to see everything. The normal key can pause jobs, and it can also change them. A key belongs to one project, so every project is an own connection.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Job | 1 minute | 1 |

- A check of Healthchecks is shown as a job, because it stands for a task that runs on a schedule.
- A job that is late but still within its grace time is shown as succeeded, with the word Late.
- Healthchecks does not tell why a job is down: it reported a failure, or nothing in time.
- With a read-only key, the link leads to the start page, because the id of a check is hidden.

## Actions

Pause a job (Disable) and resume it (Enable). Healthchecks cannot start a job.

## Tested with

Healthchecks 5.1 in a container on 2027-01-01, with jobs in every state except late, both keys, and a wrong key. Late is tested with a made-up answer. The hosted service was not tested.

Sources: [API](https://healthchecks.io/docs/api/), [source code](https://github.com/healthchecks/healthchecks/blob/master/hc/api/models.py).
