# Pangolin

Which public address leads to which app, how it is protected, and if the tunnels to the home are up.

## Connect

| Field | Value |
|---|---|
| Address of the API | Where the integration API answers. It listens on port 3003 inside the network, or on an own domain |
| Organization ID | The ID of the organization, as in the address of the dashboard |
| API key | Made under API Keys of the organization |

The integration API is off by default. Turn it on with `enable_integration_api: true` under `flags` in `config.yml`, and start Pangolin again. The key only needs List Resources and List Sites. With Update Resource, addresses can be turned on and off here.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Route, tunnel | 1 minute | 2, and more above 100 of them |

- A resource is down when all its targets are unhealthy, when their site is offline, or when it has no target. Pangolin only knows the health of a target with a health check.
- The sign-in of Pangolin and codes by mail are shown as single sign-on. A password, a PIN and a header login are shown as a password.
- Resources for TCP and UDP have no host name. They are shown with their port.
- A site of Pangolin is shown as a tunnel. Pangolin tells if it is online through its resources, so a site without resources can be unknown, and is then shown as stopped.
- Pangolin does not tell if its own server is on the internet. The site finds that out by opening the address.
- Private resources and clients are not shown.

## Actions

Turn an address on and off.

## Tested with

Pangolin 1.29.1 in a container on 2027-01-01: two resources, a local site, turning off and on, a key without the right to change, and a wrong organization. A site with a tunnel, health checks and ports are tested with made-up answers in the shape of the real ones.

Sources: [integration API](https://docs.pangolin.net/manage/integration-api), [source code](https://github.com/fosrl/pangolin/blob/main/server/routers/integration.ts).
