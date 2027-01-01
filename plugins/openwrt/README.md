# OpenWrt

A router or access point with OpenWrt: its load, the internet line, and every device on the network.

## Connect

The router needs the package `uhttpd-mod-ubus`, which comes with the web interface LuCI. Sign in as root over SSH and make a user with the two commands of the guide. The first writes an access list, `/usr/share/rpcd/acl.d/labstead.json`. The second makes a user that may only do what this list names.

| Field | Value |
|---|---|
| Address | The page of the router, for example `https://192.0.2.1` |
| User name | `labstead`, as in the commands |
| Password | The one chosen in the second command |

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine, Internet | 30 seconds | 1, with six questions in it |
| Device | 30 seconds | 1, with four questions and two for each Wi-Fi network. Every 10 minutes 1 more |

- Names come from the DHCP leases and the names the router knows.
- A device on a cable is online when something from it went through the router in the last 5 minutes. One on Wi-Fi is online while it is connected.
- Signal and speed are shown for devices on Wi-Fi.
- A device that is connected to another access point is seen, but not its signal. Connect that access point too, and both are shown as one device.
- The router is an access point when it has no internet line of its own.

## Actions

Reboot the router, and disconnect a device from Wi-Fi so that it connects again.

## Tested with

OpenWrt 25.12.7 in a small virtual machine on 2027-01-01, with the access list of the guide, five devices with leases, one of them unplugged, and a reboot. It has no radio, so Wi-Fi is tested with made-up answers after the source code of [iwinfo](https://github.com/openwrt/rpcd/blob/master/iwinfo.c) and [hostapd](https://github.com/openwrt/openwrt/blob/main/package/network/services/hostapd/src/src/ap/ubus.c).

## Missing

- Updates. Connect the router over SSH too, then its new versions are shown.
- Blocking a device.
