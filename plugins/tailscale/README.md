# Tailscale

The devices of a Tailscale network, and what is published in it.

## Connect

There are two sources. Both can be connected, then the site joins what they know.

| Source | Needs | Shows |
|---|---|---|
| Tailscale on a connected machine | Nothing. The site runs `tailscale status` in a container with Tailscale, or on a machine | Devices, direct or relayed, latency, traffic with this machine, Serve and Funnel |
| Tailscale account | A client secret or an access token | All devices with version, key expiry, routes and approval, Services, and what changed. Can approve and remove devices |

A client secret comes from *Trust credentials* and does not expire. *Read* for *Devices: Core* is the least that works.

| Permission | For |
|---|---|
| Devices: Core, Read | Devices |
| Devices: Core, Write | Block, allow, remove, disable key expiry |
| Devices: Routes, Write | Allow routes |
| Services, Read | Published services |
| Configuration logs, Read | Devices that were added or removed |
| Settings, Read | To know if devices need approval. Without it, *Block* is not offered |

An access token works too. It has all rights of its user and ends after at most 90 days.

## What it reads

| Kind | How often | Requests or commands |
|---|---|---|
| Devices | 30 seconds | 1 |
| Direct or relayed, and latency, for at most 8 devices that are in use | 1 minute | 2, only on a connected machine |
| Published services | 5 minutes | 2, and 1 for each of at most 20 services |
| Events | 10 minutes | 1, only with an account |

Devices that are not in use are not asked for their latency, because that would wake up phones. Rented exit nodes of Mullvad are left out.

## Tests

Tested on 2027-01-01: the connected machine with real clients 1.104.7 from `ghcr.io/tailscale/tailscale` on an own Headscale server without internet. The account is tested with answers in the shape of the official API description, and only the answer to a wrong key comes from the real service. Funnel is tested with the shape of its settings, because Headscale has no Funnel.

Sources: [API description](https://tailscale.com/api), [client secrets](https://tailscale.com/docs/features/oauth-clients), [Serve](https://tailscale.com/docs/features/tailscale-serve).
