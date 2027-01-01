# WireGuard

The devices of plain WireGuard, on any machine or container that is connected to the site.

## Connect

Nothing to enter. The plugin looks for WireGuard on all connected machines and in containers with `wireguard` in the name of their image. With a name in *Container or machine* it only looks there.

`wg` needs root rights. On a machine that is connected over SSH, the user needs them for this command.

## What it reads

One command every 30 seconds on each machine that has WireGuard. Every 30 minutes, it looks again at the other machines.

- Private keys and preshared keys are taken out on the machine itself. They never reach the site.
- Names come from the comments in `/etc/wireguard/*.conf`, as PiVPN, wg-easy and the usual install scripts write them, and from the folders of the linuxserver image. Without a name, the address is shown.
- A device is online when its last handshake is less than about 3 minutes old. WireGuard only makes handshakes while there is traffic.
- Interfaces of NetBird, Tailscale and cluster networks are left out.

## What it cannot do

It changes nothing. `wg` can remove a device, but it comes back after a restart, and there is no standard place for the configuration.

## Tests

Tested on 2027-01-01 with the WireGuard of Linux 7.3 in two containers and real clients. The ways to write names are tested with examples of each tool.

Source: [wg(8)](https://man7.org/linux/man-pages/man8/wg.8.html).
