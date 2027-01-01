# Gluetun

The VPN tunnel with its country, public address and forwarded port.

## Connect

| Field | Value |
|---|---|
| Address | The control server, for example `http://192.0.2.10:8000`. Port 8000 has to be published |
| API key | The key in `HTTP_CONTROL_SERVER_AUTH_DEFAULT_ROLE`, or in `/gluetun/auth/config.toml` |

Both places can be read from the container. Current versions need a key for every route. A key may be limited to some routes. What it cannot read is left out.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| VPN | 30 seconds | 4: state, public address, forwarded port and settings |

- Gluetun calls the tunnel running even when it has no connection. So the tunnel counts as down when its public address was known and is gone, and as starting when it was never known.
- The control server does not tell if the kill switch is on. The firewall of Gluetun always stops traffic outside the tunnel, so it is shown as on.
- The settings contain the keys of the VPN. The plugin only uses the name of the provider and the countries, and keeps nothing else.

## Actions

Start, stop and restart the tunnel. Change server connects again, and Gluetun picks another server. With a country from the list it only uses that country until the container starts again or the server is changed without a country.

## Tested with

- Gluetun, the image of 2026-12-31, in a container without a VPN account: state, settings, start, stop, change of the country, a wrong key.
- A connected tunnel, the public address, the forwarded port and older paths are tested with answers in the shape of the source code, because a connection needs an account.

Sources: [control server](https://github.com/qdm12/gluetun-wiki/blob/HEAD/setup/advanced/control-server.md), [source code](https://github.com/qdm12/gluetun/tree/master/internal/server).
