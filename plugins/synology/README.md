# Synology

Shows and controls a Synology NAS with DSM 6.2 or 7 over the web API that DSM itself uses.

## What it shows

- The NAS: processor, load, memory without cache, temperature, network, disk use, model and version.
- Storage pools with their layout, use, state, and the progress and end of the last data scrubbing.
- Volumes, and shared folders with their quota. DSM knows the size of a shared folder only when the volume counts it.
- Disks with temperature, S.M.A.R.T. state, bad sectors and the life that is left. They are known by serial number.
- Containers of Container Manager (before DSM 7.2: Docker), with processor and memory use, logs and address. They are left out when another connection, such as Docker, sees the same containers.
- Packages with an own app on the desktop, such as Synology Photos or Plex.
- Updates of DSM and of packages.
- Scrubbing, disk tests and own tasks of Task Scheduler with their last result.
- A UPS that is connected to the NAS.
- Starts, power problems, warnings and errors from the system log, without names and addresses of people.

## What it can do

Start, stop and restart containers, start and stop packages, run, enable and disable own tasks, start and stop data scrubbing, test disks, restart and shut down the NAS, and install updates of packages.

A package is updated the way Package Center does it: the NAS downloads it from its own catalog and installs it. It does not start when other packages have to change too, or when the package wants to ask something. Updates of DSM are only shown. They are installed in DSM under *Control Panel*, *Update & Restore*.

## Connect

Use the address of DSM, usually `https://` and port 5001.

DSM shows storage, load and containers only to members of the group *administrators*, and has no role that can only read. So make an own user for this site:

1. Open *Control Panel*, *User & Group* and create a user.
2. Add it to *administrators*.
3. Choose *No Access* for every shared folder.
4. Under *Applications*, allow *DSM* and deny the rest.

### Two-step sign-in

If the account uses a sign-in app, enter its current 6 digits once. DSM then trusts this site, and no other code is needed. When the site is removed from the trusted devices of the account, it asks for a new code.

## Tested with

There is no DSM that may run without hardware of Synology, so this plugin is tested against a fake. Its answers have the shape of what real NAS systems sent:

| Version | Where the answers come from |
|---|---|
| DSM 6.2 | Fixtures of [py-synologydsm-api](https://github.com/mib1185/py-synologydsm-api) from a DS1819+, DS1515+, DS918+ and DS213+ |
| DSM 7.1.1 to 7.4.1 | Fixtures and notes of [mcp-synology](https://github.com/cmeans/mcp-synology) from a DS1618+ and virtual systems |

Checked on 2027-01-01. Reports from a real NAS are welcome.

## Missing

- High availability clusters, expansion units and iSCSI.
- Virtual Machine Manager.
- Logs of containers on DSM 7.1 start today.
- Messages of the system log are only recognized in English. Warnings and errors are shown in every language.
- Backup, snapshot and replication tasks and packages are left out on purpose.

## Sources

- [DSM Login Web API Guide](https://global.download.synology.com/download/Document/Software/DeveloperGuide/Os/DSM/All/enu/DSM_Login_Web_API_Guide_enu.pdf)
- [synology-api](https://github.com/N4S4/synology-api) for tasks, packages and container use
- [Notes about the UPS and the log](https://github.com/sentania-labs/vcf-content-factory/tree/main/knowledge/context/api-maps)
- [dsui](https://github.com/ingoau/dsui) and [nasvue](https://github.com/IGProd/nasvue) for scrubbing and disk tests
