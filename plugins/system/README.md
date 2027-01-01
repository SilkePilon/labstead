# System updates

Finds and installs updates of the operating system and firmware, on every machine that can run a command.

This plugin needs no address and no key. It works through SSH, Docker, Kubernetes or Proxmox, whatever connects the machine. Installing needs root on the machine, or the short list of allowed commands that the SSH plugin sets up.

## Systems

| System | With | Install | Only security | Rollback |
|---|---|---|---|---|
| Debian, Ubuntu, Raspberry Pi OS, Mint, Armbian, Proxmox | `apt` | Yes | Yes | No |
| Fedora, RHEL, Rocky, AlmaLinux, CentOS Stream | `dnf` | Yes | Yes | No |
| openSUSE Leap and Tumbleweed | `zypper` | Yes | Leap | No |
| openSUSE MicroOS, Leap Micro | `transactional-update` | Yes | No | Yes |
| Arch, Manjaro, EndeavourOS | `pacman` | Yes | No | No |
| Alpine | `apk` | Yes | No | No |
| Void | `xbps` | Yes | No | No |
| Fedora CoreOS, Silverblue | `rpm-ostree` | Yes | No | Yes |
| Bluefin, uBlue, other image systems | `bootc` | Yes | No | Yes |
| FreeBSD | `pkg`, `freebsd-update` | Yes | No | System only |
| Apps | `snap`, `flatpak`, `brew` | Yes | No | No |
| Firmware | `fwupd`, Raspberry Pi boot loader | Yes | No | No |
| Gentoo | `portage` | Only shown | | |
| OpenWrt | | New version is shown | | |

A new release of Debian, Ubuntu, Fedora, Alpine, Leap or OpenWrt is shown with the official steps. It is never installed from here.

Proxmox nodes are left to the Proxmox plugin when it reports their updates.

## What happens during an install

1. Free space, battery and rights are checked. Nothing starts when one of them is not enough.
2. When another package manager runs, the install waits up to 15 minutes.
3. An installation that was interrupted before is repaired first.
4. The install runs on the machine itself, apart from the connection. It goes on when the connection breaks or when Labstead restarts, and Labstead follows it again afterwards.
5. The list is read again. The update only counts as installed when versions really changed.

Own configuration files are kept. The new version is saved next to them (`.dpkg-dist`, `.rpmnew`, `.pacnew`), and the result names these files. Services that failed during the update are named too.

Logs of the last installs are in `/var/lib/labstead-jobs` on the machine.

## Settings

| Setting | Default |
|---|---|
| Packages | All updates. "Security updates" works with `apt`, `dnf` and Leap, others keep installing everything |
| Check every | 6 hours |
| Reboot after an update | Off. When on, the machine reboots only if the update needs it, and the update ends when the machine and its apps are back |

## Arch

Arch does not support partial updates, so the whole system is updated at once. Checking for updates uses a copy of the package lists and never touches the real ones. News from archlinux.org since the last update is shown with the update.

## Add a package manager

A package manager is one file in `src/drivers` with a few shell lines: how to find it, how to list updates, how to install them. `src/drivers/apk.ts` is a short example. Add it to `src/drivers/index.ts`.

## Limits

- Installed for real: Debian 13, Ubuntu 24.04, Fedora 44, AlmaLinux 9, openSUSE Leap 16 and Tumbleweed, Arch, Alpine, Void, Fedora CoreOS with reboot and rollback, FreeBSD 14 with patches.
- Written from the documentation and not tried on a real system yet: `transactional-update`, `bootc`, `snap`, `flatpak`, `brew`, `fwupd`, the Raspberry Pi boot loader, `portage`.
- Changelogs are not read. Notes contain the kernel, packages that are held back and news of Arch.
- macOS, Windows, OPNsense and pfSense are not supported.
