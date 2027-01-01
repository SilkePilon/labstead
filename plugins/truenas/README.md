# TrueNAS

Shows and controls a TrueNAS server (Community Edition, before called SCALE) over its websocket API.

## What it shows

- The server: processor, load, memory without the cache of ZFS, temperature, network, disk use, version and a needed reboot. Live numbers come every 10 seconds over one open connection.
- Pools with their layout, use, errors, and the progress and end of the last scrub.
- Disks with their pool, size, temperature and errors. They are known by serial number, because names such as `sda` change after a reboot.
- Datasets with use and quota. A dataset that is shared over SMB or NFS is shown as a network share.
- Apps with processor and memory use, logs, address and new versions.
- Virtual machines.
- Scrub schedules and cron jobs with their last result.
- Alerts of TrueNAS that are not dismissed, without the ones this site has itself.
- Updates of TrueNAS and of apps.
- Charts from the history TrueNAS already keeps.

## What it can do

Start, stop and restart apps, start, shut down, reboot and force off virtual machines, reboot and shut down the server, start and stop scrubs, run and pause scrub schedules and cron jobs, dismiss alerts, and install updates.

An update of TrueNAS goes the official way: TrueNAS downloads and checks it, installs it next to the running version, and reboots. It does not start while a pool is not healthy. The old version stays in the boot menu of TrueNAS.

## Connect

Use the address with `https://`. TrueNAS ends every API key that is sent without encryption, so this plugin refuses an address with `http://` before anything is sent.

Make a user for this site. *Readonly Admin* is enough to see everything. Rebooting and shutting down the server needs *Full Admin*. For less, these roles can go in a group of their own:

| Role | For |
|---|---|
| `READONLY_ADMIN` | Seeing everything |
| `APPS_WRITE` | Start, stop and update apps |
| `VM_WRITE` | Start and stop virtual machines |
| `POOL_WRITE` | Scrubs |
| `POOL_SCRUB_WRITE`, `SYSTEM_CRON_WRITE` | Schedules |
| `ALERT_LIST_WRITE` | Dismiss alerts |

TrueNAS allows about 20 sign-ins per minute. This plugin needs one or two when it starts.

## Tested with

| Version | How |
|---|---|
| 25.10.10 | Real server in a virtual machine with a RAIDZ1 pool, a share, an app and a virtual machine, 2027-01-01 |

Failed disks, temperatures, new app versions and the installation of a system update are only tested with made-up answers.

## Missing

- TrueNAS CORE, and versions before 25.04. They have another API.
- On 25.04 there are no updates of the system, because its API has no documented call for it.
- Disk tests. TrueNAS 25.10 took them out of its API.
- Replication, snapshots and cloud tasks are left out on purpose.

## Sources

- [API of TrueNAS 25.10](https://api.truenas.com/v25.10/)
