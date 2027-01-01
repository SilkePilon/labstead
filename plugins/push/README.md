# Push check

Watches jobs that run by themselves, such as an import at night. The job opens an address when it is done. When it fails or stays silent for too long, an alert follows.

## Connect

Enter the name of the job and how often it runs. After connecting, the card shows the *Address for calls*. Add another connection for the next job, so each one has its own address.

| Call | Meaning |
|---|---|
| `ADDRESS` | Done |
| `ADDRESS/start` | Started. The time until the next call is the duration |
| `ADDRESS/fail` | Failed. The text of a `POST` is the reason |
| `ADDRESS/3` | Exit code 3. `0` means done |
| `ADDRESS?status=down&msg=Text` | Failed, as Uptime Kuma writes it. `status=up` and `ping=120` work too |

```sh
import-photos; curl -fsS -m 10 --retry 3 "ADDRESS/$?"
```

The address is a secret: who has it can report the job as done.

## Alerts

A job is down when it failed, or when its time passed and a tenth of that time more, at least a minute and at most an hour. The alert follows two minutes later. A check can be paused.

## Tested

`test/plugin.test.ts`, and with `curl` against the whole server, 1 January 2027.

## Missing

Jobs with a cron rule instead of a fixed time between two runs.
