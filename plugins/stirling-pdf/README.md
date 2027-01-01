# Stirling PDF

If Stirling PDF answers, its version, and how often it is used. It never reads documents or their names.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| API key | Only when Stirling PDF has a login. From *Account*, *API Keys* |

## What it reads

| Kind | How often | Requests |
|---|---|---|
| The app: state and version | 1 minute | 1, works without a key |
| Statistics: actions since the start, browsers that were active in 7 days | 10 minutes | 2 |

Stirling PDF counts from zero after each start. The active browsers are only counted when there is no login. When `METRICS_ENABLED` is `false`, there are no statistics.

## Tested with

Stirling PDF 3.6.3 (the image `latest-ultra-lite`) in a container without internet, on 2027-01-01, without a login. A server with a login, and one that is down, are tested with made-up answers.

Source: [the info routes](https://github.com/Stirling-Tools/Stirling-PDF/blob/HEAD/app/core/src/main/java/stirling/software/SPDF/controller/web/MetricsController.java).
