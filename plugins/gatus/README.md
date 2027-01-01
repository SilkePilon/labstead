# Gatus

The checks of Gatus with their response time, what failed, and when certificates end.

## Connect

| Field | Value |
|---|---|
| Address | The page of Gatus, for example `http://192.0.2.10:8080` |
| User, password | Only when `security.basic` is in the configuration |

A Gatus that signs in with OIDC cannot be connected, because it has no other way in.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Check | 30 seconds | 2: the last results, and the metrics when they are on |
| Certificate | The same | None extra |

- `metrics: true` in the configuration adds certificates and the type of every check. Without it everything else still works.
- Checks with the same name get their group behind it.
- Older response times come from Gatus, up to 30 days. Older uptime does not, because Gatus only gives one number for a period.
- Suites are not shown.

## Actions

None. Gatus is set up with a file and has no way to pause a check.

## Tested with

Gatus v5.38.0 in a container on 2027-01-01, with a login, good and failed checks of HTTP and TCP, a certificate, and a wrong password. Gatus does not tell its version.

Sources: [API](https://github.com/TwiN/gatus#api), [source code](https://github.com/TwiN/gatus/tree/master/api), [metrics](https://github.com/TwiN/gatus#metrics).
