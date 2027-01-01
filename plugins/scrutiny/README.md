# Scrutiny

The disks that [Scrutiny](https://github.com/AnalogJ/scrutiny) watches: health, temperature, age, write endurance and what is wrong with them. The [fork of Starosdev](https://github.com/Starosdev/scrutiny) works the same way.

## Connect

Enter the address, usually port 8080. Scrutiny itself has no login, so nothing else is needed. Anybody in the network can open it.

The fork can ask for a login. Create a token under Settings, API tokens with the scope `read`.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Disk | 5 minutes | 1 for the list, and 1 per disk after a new measurement |

- A disk is `failed` when the disk itself says so, and `degraded` when only Scrutiny finds its values suspicious. The choice under *Device Status - Thresholds* in the settings of Scrutiny is followed.
- The reason is written in words, such as "8 sectors cannot be read".
- The same disk of another plugin is joined by its serial number. The health of Scrutiny is used then. Scrutiny measures once a day, so the temperature of the other plugin is used when the one of Scrutiny is older than an hour.
- After 3 days without a measurement the disk says so, and its temperature is left out.
- Archived disks are left out.

It changes nothing.

## Tested with

Scrutiny 0.11.0 and the fork 2.5.0 in containers, on 2027-01-01, with the sample disks of the Scrutiny source code: ATA, NVMe and SAS, healthy and failing. Once with the login of the fork and a token that can only read.

## Missing

ZFS, mdadm and Btrfs pools of the fork. The plugins for Linux machines, TrueNAS and Proxmox VE show pools.

Sources: [routes](https://github.com/AnalogJ/scrutiny/blob/master/webapp/backend/pkg/web/server.go), [login of the fork](https://github.com/Starosdev/scrutiny/blob/master/docs/AUTH.md).
