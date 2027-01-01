# Unraid

Shows and controls an Unraid server over its official GraphQL API.

## What it shows

- The server: processor, memory, temperature, network, disk use and version.
- The array with its parity, use, state, and the progress and end of the last parity check. Other pools with their file system.
- Disks with temperature, errors and state. They are known by their serial number. A disk that sleeps has no temperature, and reading it here does not wake it.
- Shares with the space they use and the space that is free for them.
- Containers with processor and memory use, logs, address and new versions. They are left out when another connection, such as Docker, sees the same containers.
- Virtual machines.
- The parity check with its last runs.
- Warnings and alerts that are not archived.
- A UPS that is connected to the server.

## What it can do

Start, stop, restart and update containers, start, shut down, reboot and force off virtual machines, start and stop a parity check, and archive notifications. A parity check that starts here also corrects parity, as the button in Unraid does by default.

## Connect

Unraid 7.2 and newer have the API. Older versions get it with the plugin *Unraid Connect*.

Open *Settings*, *Management Access*, *API Keys* and create a key. The role *VIEWER* sees everything and changes nothing. For the buttons, add these permissions:

| Permission | For |
|---|---|
| `DOCKER:UPDATE_ANY` | Start, stop, restart and update containers |
| `VMS:UPDATE_ANY` | Start and stop virtual machines |
| `ARRAY:UPDATE_ANY` | Parity check |
| `NOTIFICATIONS:UPDATE_ANY` | Archive notifications |

## Tested with

Unraid needs a license and an own USB stick, so this plugin is tested against a fake. Every query and change is checked against the official schemas of these versions of the API, and the units come from its source code.

| Version of the API | Result |
|---|---|
| 4.37.19 | Everything |
| 4.34.0, 4.31.1 | Everything, network speed is missing |
| 4.29.2, 4.25.3 | No logs, no updates of containers, no network speed |

Checked on 2027-01-01. Reports from a real server are welcome.

## Missing

- Updates of Unraid itself and of its plugins, and restarting or shutting down the server. The API has nothing for them.
- The S.M.A.R.T. state of disks. Reading it can wake disks that sleep.
- Processor and memory use of virtual machines.
- The schedule of the parity check.
- Starting and stopping the array.

## Sources

- [Unraid API documentation](https://docs.unraid.net/API/)
- [Source code and schema of the API](https://github.com/unraid/api)
- [Notes of unraid-api](https://github.com/ruaan-deysel/unraid-api) about versions
