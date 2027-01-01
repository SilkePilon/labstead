# openmediavault

Shows and controls an openmediavault server over the RPC that its own web page uses.

## What it shows

- The server: processor, load, memory, network, disk use, version and a needed restart.
- File systems with their use, and shared folders.
- Software RAID with its disks, state and progress. This needs the plugin *openmediavault-md*.
- Disks with temperature and the state that S.M.A.R.T. gives. They are known by serial number.
- Services that are turned on and do not run.
- Scheduled tasks and disk tests, with the result of the runs that were started here.
- Packages with an update, and which of them fix a security problem.

## What it can do

Run, enable and disable scheduled tasks, run disk tests, start and stop a RAID check, search for updates, install them, restart and shut down the server.

Installing updates is the same as *Install* under *System*, *Update Management*: all packages at once. The real output is shown while it runs. When a task is enabled or disabled, only the change of the tasks is applied. Other changes that wait in openmediavault keep waiting.

## Connect

openmediavault shows everything to administrators and nothing to others, so there is no smaller right.

1. Open *Users*, *Users* and create a user for this site.
2. Add it to the group *openmediavault-admin*.
3. Save and apply the change.

The user *admin* works too. An account with a second step at the sign-in does not work.

## Tested with

| Version | How |
|---|---|
| 8.11.0 | Real server in a virtual machine with Debian 13, a RAID mirror, two file systems, a shared folder and tasks, 2027-01-01 |

Tested for real: the sign-in, a wrong password, everything that is shown, running a task, a task that fails, disabling a task, a RAID check, searching for updates, installing them and a restart. Broken disks, a degraded RAID and a stopped service are only tested with made-up answers.

## Missing

- Versions before 8 are not tested.
- The size of shared folders. openmediavault does not count it.
- ZFS, LVM and the containers of other plugins. Use the Docker plugin for containers.
- Starting a test for a single disk without a schedule. The RPC has nothing for it.
- Results of tasks that openmediavault ran by itself.
- Backup, rsync and snapshot tasks are left out on purpose.

## Sources

- [Source code of the RPC services](https://github.com/openmediavault/openmediavault/tree/master/deb/openmediavault/usr/share/openmediavault/engined/rpc)
- [openmediavault documentation](https://docs.openmediavault.org/en/stable/)
