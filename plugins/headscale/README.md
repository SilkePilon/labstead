# Headscale

The devices of a private network that Headscale runs.

## Connect

| Field | Value |
|---|---|
| Address | The `server_url` of Headscale, for example `https://headscale.example.com` |
| API key | `headscale apikeys create --expiration 365d` on the server |

Headscale has no keys with fewer rights.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Devices, and routes that wait for approval | 30 seconds | 1 |

Headscale does not know the system and version of a device, or if it is connected directly. Connect [Tailscale](../tailscale/README.md) on one of the machines too, then the site joins both.

## Actions

| Action | What happens |
|---|---|
| Block | The key of the device expires now. It is signed out |
| Allow | The key is valid again and does not expire |
| Disable key expiry | The key stays valid |
| Remove | The device is gone and has to sign in again |
| Allow routes | All networks and the exit node that the device offers are allowed |

Allow and disable key expiry need version 0.29. With older versions they are not offered, because the same request would sign the device out there.

## Tests

Tested on 2027-01-01 with `ghcr.io/juanfont/headscale` 0.29.9 and real Tailscale clients 1.104.7 in a network without internet: devices, routes, and every action.

The plugin uses the API `v1`. Headscale 0.30 has a new one and keeps `v1` until 0.33.

Source: [API description](https://github.com/juanfont/headscale/blob/v0.29.9/gen/openapiv2/headscale/v1/headscale.swagger.json).
