# pfSense

The firewall itself, the internet line, the devices on the network, VPN and old packages.

pfSense has no API of its own. This plugin uses the package [pfSense-pkg-RESTAPI](https://pfrest.org), which is made by the community and not by Netgate. It has to be installed again after an update of pfSense.

## Connect

| Field | Value |
|---|---|
| Address | The page of pfSense, for example `https://192.0.2.1` |
| API key | Made under System, REST API, Keys, by the user the key is for |

A key may do what its user may do. Each request has its own privilege, and the guide next to the field lists them all:

| Privileges | For |
|---|---|
| `api-v2-status-system-get`, `api-v2-system-version-get`, `api-v2-system-hostname-get` | The firewall. Needed |
| `api-v2-status-interfaces-get`, `api-v2-status-gateways-get` | The internet line |
| `api-v2-diagnostics-arp-table-get`, `api-v2-status-dhcp-server-leases-get` | Devices |
| `api-v2-status-wireguard-peers-get`, `api-v2-status-openvpn-server-connections-get`, `api-v2-status-openvpn-clients-get`, `api-v2-status-ipsec-sas-get` | VPN |
| `api-v2-system-packages-get` | Old packages |
| `api-v2-diagnostics-reboot-post`, `api-v2-diagnostics-halt-system-post` | Reboot and shut down |

What is not allowed is left out, and asked for again after an hour.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine | 1 minute | 1, and 2 more every hour |
| Internet, Issue | 30 seconds | 2 |
| Device, VPN | 1 minute | 5, and the leases every 2 minutes |
| Update | 12 hours | 1 |

- The processor use is an estimate of the package, made from the load.
- A device is online while the firewall has talked to it in the last 20 minutes.
- Devices on the side of the provider are left out.
- With several gateways, one that is offline or loses packets is shown under Needs attention.

## Actions

Reboot and shut down.

## Tested with

Only with made-up answers on 2027-01-01, written after the source code of [version 2 of the package](https://github.com/pfrest/pfSense-pkg-RESTAPI) and of [pfSense](https://github.com/pfsense/pfsense). pfSense itself has an installer that needs a person, so it did not run here.

## Missing

- Memory and disk use. The package only gives a share, without a size.
- Updates of pfSense. The package can start one, but does not tell if there is a new version.
