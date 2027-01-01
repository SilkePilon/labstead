# Proxmox VE

Shows and controls one Proxmox VE server or a whole cluster.

## What it shows

- The cluster or server with its version, and a warning when the cluster has no quorum.
- Every node, virtual machine and container: state, processor, memory, disk, network, system, addresses, tags, notes, autostart and locks. Templates are left out.
- Storage with its use, ZFS pools with health and the last scrub, thin pools whose metadata runs full, and Ceph.
- Disks with SMART health, wear, temperature and age. SMART data of hard disks is read twice a day, so they can sleep.
- Replication jobs, user syncs and failed tasks of the last 3 days.
- Updates of every node with security marks, release notes and a reminder when a new kernel waits for a reboot.
- Charts from the history that Proxmox VE already keeps, so they are full from the first minute.

The same machine seen by Docker, SSH or Tailscale is joined with its guest, because the MAC address, hardware number, name and addresses are known here.

## What it can do

Start, shut down, reboot, force off, suspend and resume guests, move them to another node, change their memory, cores, disk size and autostart, open consoles, read logs, reboot and shut down nodes, run and pause replication, and install updates. Every task is followed until it ends, with its log as steps.

## Connect

Open *Shell* of a node in Proxmox VE and paste one of these commands. It prints one line to copy. Running it again makes a new token and ends the old one.

### Read only

```sh
(
set -e
rights=Datastore.Audit,Mapping.Audit,Pool.Audit,SDN.Audit,Sys.Audit,Sys.Syslog,VM.Audit
pveum role list --output-format json | grep -q VM.GuestAgent.Audit && rights=Datastore.Audit,Mapping.Audit,Pool.Audit,SDN.Audit,Sys.Audit,Sys.Syslog,VM.Audit,VM.GuestAgent.Audit
pveum role add LabsteadRead --privs "$rights" 2>/dev/null || pveum role modify LabsteadRead --privs "$rights"
pveum user add labstead@pve --comment Labstead 2>/dev/null || true
pveum acl modify / --users labstead@pve --roles LabsteadRead
pveum user token remove labstead@pve read >/dev/null 2>&1 || true
pveum user token add labstead@pve read --privsep 1 --output-format json > /dev/shm/labstead.json
pveum acl modify / --tokens 'labstead@pve!read' --roles LabsteadRead
printf '\nAPI token:\nlabstead@pve!read=%s\n' "$(sed 's/.*"value":"\([^"]*\)".*/\1/' /dev/shm/labstead.json)"
rm /dev/shm/labstead.json
)
```

### With control

```sh
(
set -e
rights=Datastore.Audit,Mapping.Audit,Pool.Audit,SDN.Audit,Sys.Audit,Sys.Syslog,VM.Audit,Datastore.AllocateSpace,Sys.Console,Sys.Modify,Sys.PowerMgmt,VM.Config.CPU,VM.Config.Disk,VM.Config.Memory,VM.Config.Options,VM.Console,VM.Migrate,VM.PowerMgmt,VM.Replicate,VM.Monitor
pveum role list --output-format json | grep -q VM.GuestAgent.Audit && rights=Datastore.Audit,Mapping.Audit,Pool.Audit,SDN.Audit,Sys.Audit,Sys.Syslog,VM.Audit,Datastore.AllocateSpace,Sys.Console,Sys.Modify,Sys.PowerMgmt,VM.Config.CPU,VM.Config.Disk,VM.Config.Memory,VM.Config.Options,VM.Console,VM.Migrate,VM.PowerMgmt,VM.Replicate,VM.GuestAgent.Audit,VM.GuestAgent.Unrestricted
pveum role add LabsteadControl --privs "$rights" 2>/dev/null || pveum role modify LabsteadControl --privs "$rights"
pveum user add labstead@pve --comment Labstead 2>/dev/null || true
pveum acl modify / --users labstead@pve --roles LabsteadControl
pveum user token remove labstead@pve control >/dev/null 2>&1 || true
pveum user token add labstead@pve control --privsep 1 --output-format json > /dev/shm/labstead.json
pveum acl modify / --tokens 'labstead@pve!control' --roles LabsteadControl
printf '\nAPI token:\nlabstead@pve!control=%s\n' "$(sed 's/.*"value":"\([^"]*\)".*/\1/' /dev/shm/labstead.json)"
rm /dev/shm/labstead.json
)
```

A token made by hand works too. Write it as `user@realm!name=secret`. With *Privilege Separation* on, the token needs its own permission on `/`.

One token works for the whole cluster. Use the address of a node that is always on. A second cluster is a second connection.

The certificate of Proxmox VE is signed by itself. It is remembered at the first connection, and a changed certificate is reported.

### SSH, optional

The API of Proxmox VE has no way to run a command on a node or inside a container. Without SSH everything above works, except:

| With SSH access | Used for |
|---|---|
| Install updates | `apt-get dist-upgrade` on the node |
| Run commands in containers and on nodes | System updates inside guests, logs of containers |
| Console without a login | `pct enter` and a shell on the node |
| Temperatures and fans | Sensors of the node |
| Start a scrub or a disk test | `zpool scrub`, `smartctl` |
| The check before a major release | `pve8to9` and its successors |

This command makes a key for root and prints it. Paste all lines, with the first and the last, into the field *SSH key*. In a cluster one key is enough, the other nodes are reached through the first one.

```sh
(
set -e
cd /dev/shm; rm -f labstead labstead.pub
ssh-keygen -q -t ed25519 -N '' -C labstead -f labstead
keys=$(grep -v ' labstead$' /root/.ssh/authorized_keys || true)
printf '%s\n' "$keys" "$(cat labstead.pub)" > /root/.ssh/authorized_keys
printf '\nSSH key:\n'; cat labstead
rm labstead labstead.pub
)
```

To take it back, remove the line that ends with `labstead` from `/root/.ssh/authorized_keys`.

## Virtual machines

Install the QEMU guest agent in a virtual machine and switch on *QEMU Guest Agent* under *Options*. Then its real disk use, addresses and system are known, and commands and system updates work in it without SSH. For a console in the browser it needs a serial port: *Hardware*, *Add*, *Serial Port*, and a login on `ttyS0` inside.

Commands through the guest agent work in Linux guests.

## Updates of nodes

One node is updated at a time. The update runs as a service on the node and goes on when the connection breaks. Its log is `/var/log/labstead-update.log`.

| Setting | Meaning |
|---|---|
| Guests during a node reboot | Shut down, or move to other nodes first. Guests that cannot move are shut down. Guests that were shut down are started again, guests that moved stay where they are |
| Reboot after a kernel update | Off by default. A reminder is shown instead |

A major release, such as 8 to 9, is never installed from here. The update links to the official guide, and with SSH it shows what the official check found.

When the enterprise package source is on without a subscription, no updates arrive. This is reported.

## Versions

Made for Proxmox VE 9 and 8. Consoles with an API token need 9.0.14 or newer, or SSH access.

## Sources

- [API viewer](https://pve.proxmox.com/pve-docs/api-viewer/)
- [User management and API tokens](https://pve.proxmox.com/wiki/User_Management)
- [Source code](https://git.proxmox.com)
