# Traefik

Which address leads to which app, how it is protected, and its requests and errors.

## Connect

| Field | Value |
|---|---|
| Address | Where the API answers: port 8080, or the address of the dashboard |
| User, password | Only when a BasicAuth middleware protects the API |

The API is off by default. With `--api.insecure=true` it listens on port 8080 without a login, so open that port in the home network only. The chart of Traefik has it ready, but without an address. The values in the guide give it one. Put a login in front of it: the API only reads, but it shows the whole configuration.

Requests and errors need `--metrics.prometheus=true`. With an API behind an address, `/metrics` has to be reachable there too. Without it everything else still works.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Route | 1 minute | 2: the configuration and the metrics. The entry points every 10 minutes |
| Certificate | 1 hour | 1, from Traefik 3.8 on |

- Each host name is one route. A name that exists with and without encryption is shown once.
- A route is down when Traefik refuses it, when its service has no servers, such as an app without pods, or when the health check of Traefik finds no server that works. Without a health check Traefik does not know that.
- Basic and digest login are shown as a password. ForwardAuth and sign-in plugins are shown as single sign-on, except the ones of CrowdSec. A login inside the app is not known here.
- Traefik does not know what a router or tunnel forwards. So a route is only called public when its entry point listens on a public address, and local when its name only exists at home. Otherwise the exposure is left out, until the site proves it itself.
- In the chart, the metrics have an own port, so requests and errors are not shown there.
- An address that another plugin knows too, such as Kubernetes or Cloudflare, is shown once. The widest exposure and the strongest sign-in count.
- Requests per address need `addRoutersLabels`. Without it they are only shown when a service has one address.
- The configuration contains the hashes of passwords. They are not used and not kept.

## Tested with

- Traefik 3.8.3 and 2.11.67 in containers on 2027-01-01: routes, chains, health checks, TCP, metrics, the API on its own port, under the dashboard address and behind a login, and certificates in 3.8.3.
- Traefik 3.7.15 in a K3s cluster on the same day, with its IngressRoutes, IngressRouteTCP, Ingresses, and a chain with a login.

Sources: [API](https://doc.traefik.io/traefik/operations/api/), [source code](https://github.com/traefik/traefik/tree/master/pkg/api), [metrics](https://doc.traefik.io/traefik/observability/metrics/prometheus/), [chart](https://github.com/traefik/traefik-helm-chart/blob/master/traefik/values.yaml).
