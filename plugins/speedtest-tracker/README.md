# Speedtest Tracker

The newest speed test of the internet connection with all older results, and a button to run a new one.

## Connect

| Field | Value |
|---|---|
| Address | The page of Speedtest Tracker, for example `http://192.0.2.10:8080` |
| API token | Made under API Tokens, with API: Read results. Add API: Run speedtest to start tests here |

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Internet | 5 minutes | 2: the newest good test and the newest failed one |
| Issue | The same | None extra |

- Older results come from Speedtest Tracker itself, so the charts are filled from the first day.
- A test that failed after the last good one is shown under Needs attention, with the reason.
- A failed test does not make the connection offline, because the test server can be the reason.
- The public address and the provider are the ones of the newest good test.
- Times are read as UTC, as Speedtest Tracker stores them by default.

## Actions

Run a speed test. The site waits for the result, which takes about half a minute. Speedtest Tracker needs its queue for this, which every image starts by itself.

## Tested with

Speedtest Tracker 1.19.0 in a container on 2027-01-01, with made-up results, a token that may only read, a wrong token, and a test that failed because the container had no internet. A test that succeeds is tested with a made-up answer.

Sources: [API](https://docs.speedtest-tracker.dev/api), [source code](https://github.com/alexjustesen/speedtest-tracker/tree/main/app/Http/Controllers/Api/V1).
