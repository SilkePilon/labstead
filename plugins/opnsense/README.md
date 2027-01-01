# OPNsense

The firewall itself, the internet line, the devices on the network, VPN and updates.

## Connect

| Field | Value |
|---|---|
| Address | The page of OPNsense, for example `https://192.0.2.1` |
| Key and secret | In the file that is downloaded when an API key is made |

Make a user for this site under System, Access, Users, with these privileges:

| Privilege | For |
|---|---|
| Lobby: Dashboard | Processor, memory, disk, temperature. Needed |
| Status: Interfaces | Which line is the internet, addresses |
| Reporting: Traffic | Speed of the internet line |
| System: Gateways | State of the internet line |
| Diagnostics: ARP Table | Devices on the network |
| Services: Dnsmasq DNS/DHCP: Settings, or Services: DHCP: Kea(v4) | Names of devices, and the ones that are offline |
| VPN: WireGuard: Status, Status: OpenVPN, Status: IPsec | VPN |
| System: Firmware | Updates |
| Diagnostics: Reboot System, Diagnostics: Halt system | Reboot and shut down |
| System: Deny config write | Takes away the right to change settings |

What is not allowed is left out, and asked for again after an hour.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine | 1 minute | 4, and 3 more every 10 minutes |
| Internet, Issue | 30 seconds | 2, and the interfaces every 5 minutes |
| Device, VPN | 1 minute | 4, and the leases every 2 minutes |
| Update | 6 hours | 1. OPNsense looks for new versions once a day |

- A device is online while the firewall has talked to it in the last 20 minutes. Others come from the DHCP leases of Dnsmasq, Kea and ISC DHCP.
- Devices on the side of the provider are left out.
- People who are connected with WireGuard and OpenVPN are devices on the private network. Connections to another server, with OpenVPN or IPsec, are VPNs.
- With several gateways, one that is offline or loses packets is shown under Needs attention.
- The latency needs monitoring of the gateway, which is a setting in OPNsense.

## Actions

Reboot, shut down, and install updates with their log. An update that needs a reboot is done when the firewall answers again.

## Tested with

OPNsense 26.7 in a small virtual machine on 2027-01-01, with a user that has only the privileges above: five devices with leases, a WireGuard peer, the update to 26.7.11 with its reboot, and missing rights. OpenVPN, IPsec, several gateways and temperatures are tested with made-up answers after the [source code](https://github.com/opnsense/core).

## Missing

- Versions before 24.7.
- Blocking a device. OPNsense has no single switch for it, only firewall rules.
- Updates of plugins apart from the system.
