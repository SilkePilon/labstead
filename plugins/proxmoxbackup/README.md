# Proxmox Backup Server

Shows if a Proxmox Backup Server runs, how busy its machine is and how full its storage is. It reads only and changes nothing. Backups themselves are not shown.

## What it shows

- The server with its version.
- Its machine: processor, memory, disk, kernel and uptime.
- Every datastore as storage, with the space in use. A datastore that cannot be reached is reported.
- Charts from the history that the server already keeps.

## Connect

Open *Administration*, *Shell* in Proxmox Backup Server and paste this command. It makes a user and a token with the role *Audit*, and prints one line to copy.

```sh
(
set -e
proxmox-backup-manager user create labstead@pbs --comment Labstead 2>/dev/null || true
proxmox-backup-manager user delete-token labstead@pbs read >/dev/null 2>&1 || true
secret=$(proxmox-backup-manager user generate-token labstead@pbs read | sed -n 's/.*"value": *"\([^"]*\)".*/\1/p')
for who in labstead@pbs 'labstead@pbs!read'; do proxmox-backup-manager acl update / Audit --auth-id "$who"; done
printf '\nAPI token:\nlabstead@pbs!read:%s\n' "$secret"
)
```

A token made by hand works too. Write it as `user@realm!name:secret`, with a colon. Give both the user and the token the role *Audit* on `/`.

The certificate is signed by the server itself. It is remembered at the first connection, and a changed certificate is reported.

## Sources

- [API viewer](https://pbs.proxmox.com/docs/api-viewer/)
- [User management and API tokens](https://pbs.proxmox.com/docs/user-management.html)
