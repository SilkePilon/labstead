# Caddy

Which address leads to which app, how it is protected, and its requests and errors.

## Connect

Connect the Docker host, the cluster or the machine that runs Caddy first. Then nothing has to be entered: the admin API of Caddy only listens inside its container, and the site reads it there.

| Field | Value |
|---|---|
| Admin address | Only when the admin API is open in the network, for example `http://192.0.2.10:2019` |
| Container or machine | Only when several run Caddy and the wrong one was found |

The admin API has no login and can change everything. So do not open it just for this site.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Route | 1 minute | 1 command in the container, or 2 requests: the configuration and the metrics |

- Each host name is one route, and a path with an own target another one. This works for a Caddyfile, JSON and labels, because Caddy translates all of them.
- Sites without a host name are only shown with an admin address, because otherwise the address of the machine is not known.
- `basic_auth` is shown as a password. `forward_auth` and sign-in plugins are shown as single sign-on, except the ones of CrowdSec.
- A route is down when the health checks of Caddy say so for all its targets. Without `health_uri` Caddy does not know that.
- Requests and errors need `metrics { per_host }` in the global options. They are shown for host names with one route, because Caddy counts by name.
- Caddy does not know what a router or tunnel forwards. So a route is only called public when Caddy listens on a public address, and local when its name only exists at home. Otherwise the exposure is left out, until the site proves it itself.
- The configuration contains the hashes of passwords. They are not used and not kept.

The command needs `wget` or `curl` in the container. The official image has `wget`.

## Tested with

Caddy 2.11.9 on 2027-01-01: over its address, and inside its container through the Docker plugin of a running site. Certificates of Caddy are not in its admin API.

Sources: [admin API](https://caddyserver.com/docs/api), [metrics](https://caddyserver.com/docs/metrics), [structure of the configuration](https://caddyserver.com/docs/json/).
