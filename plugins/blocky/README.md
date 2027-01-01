# Blocky

Ad blocking and DNS queries of Blocky.

## Connect

The address of the HTTP port, for example `http://192.0.2.10:4000`. Blocky has no login.

It needs one of these in its configuration. With `statistics` there are also lists of domains and devices:

```yaml
statistics:
  enable: true
prometheus:
  enable: true
```

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Ad blocking | 30 seconds | 2 |

## Actions

Pause for some time or until resumed, resume, update block lists and clear the cache. Blocky cannot allow or block a domain over its API, that is done in its configuration file.

## Tests

Tested on 2027-01-01 with the container `ghcr.io/0xerr0r/blocky` version 0.39.0. Versions without statistics are tested with the metrics of the same version.

Source: [API description](https://github.com/0xERR0R/blocky/blob/main/docs/api/openapi.yaml).
