# InfluxDB

Buckets with their size, tasks that fail and own queries from [InfluxDB 2](https://docs.influxdata.com/influxdb/v2/).

## Connect

Create a token under Load Data, API Tokens, with *Custom API Token*. It only needs **Read** for Buckets and Tasks. In a container that was set up with `DOCKER_INFLUXDB_INIT_ADMIN_TOKEN` the site can offer that one, but it may do everything.

InfluxDB 1 and 3 have another API and do not work.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Database: the server and every bucket | 5 minutes | 3 |
| Job: tasks with their last run | 1 minute | 1 |
| Statistics: own queries | 1 minute | 1, and 1 per query. None without own queries |

Buckets of InfluxDB itself are left out. Sizes come from `/metrics`, which needs no token. They are missing when that page is turned off.

## Own queries

Add a name, a query in Flux and a unit in the settings. The last value is shown, and the site keeps its history. A query with several tables gives up to 10 numbers.

```flux
from(bucket: "sensors") |> range(start: -5m) |> filter(fn: (r) => r._field == "watts") |> last()
```

When a query is wrong, the site says what InfluxDB answered. It changes nothing.

## Tested with

InfluxDB 2.10.3 in a container, on 2027-01-01, with a token that can only read: a bucket, a task that works and one that fails, a good and a wrong query, and a wrong token.

Sources: [API](https://docs.influxdata.com/influxdb/v2/api/), [measurements](https://docs.influxdata.com/influxdb/v2/reference/internals/metrics/).
