# SSH

Connects any machine with an SSH server: Linux, BSD, macOS, OpenWrt and most NAS systems.

## What it gives

- State of the machine, with reboot, shut down and wake up
- Terminal
- Files
- Logs, from the journal or the system log
- A way for other plugins to read the machine and install its updates

## Connect with a limited user

This is the safest way. Run the command that the setup shows, once, in a terminal on the machine. It is the file `src/join.sh` of this plugin, and it does this:

1. Creates the user `labstead`. It has no password, so only a key can sign in.
2. Creates a new key for it. Port forwarding is off for this key.
3. Writes `/etc/sudoers.d/labstead`, a list of commands the user may run as root: the exact commands that install updates, `reboot`, `poweroff`, and `smartctl` for each disk. Nothing else.
4. Adds the user to the groups that may read logs.
5. Prints the key and removes it from the machine.

Copy the key into "Private key". A second command removes all of it again.

On a machine without `sudo`, the user is created without the list. Status, logs and terminal work, updates and reboots do not.

## Connect with an own user

Fill in the user and a password or a private key. With a key that has a passphrase, fill in the passphrase as well. For `sudo` with a password, the password of the user is used, or "Password for sudo" when it differs.

A jump host is written as `user@address`. Several are separated by a comma.

## Machines that sleep

Set "Usually" to "Sleeps or is switched off". The machine is then shown as stopped instead of offline, and no alert is sent.

"Wake up" sends a Wake on LAN packet from Labstead and from other machines in the same network, because a container cannot always reach the whole network. Wake on LAN has to be on in the BIOS and in the system of the machine, and the machine has to be connected with a cable.

## What is stored

The password and the key are stored encrypted. The fingerprint of the machine is remembered at the first visit, and a machine with another fingerprint is refused.

## Limits

- Tested with Linux and FreeBSD. macOS and NAS systems are expected to work, but were not tried.
- On a machine without `sudo` but with `doas`, the limited user gets no rights for updates.
- Windows is not supported.
- A system without a normal shell, such as a switch or a router with its own command line, does not work.
