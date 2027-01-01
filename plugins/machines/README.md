# Machines

Processor, memory, disks, sensors and timers of every machine.

This plugin needs no address and no key. It reads each machine that can already run a command, no matter how it is connected: over SSH, through Docker, Kubernetes or Proxmox.

## What it shows

| Subject | Values |
|---|---|
| Processor | Use in total and per thread, load, waiting time, temperature, fan |
| Memory | Use without cache that can be freed, swap. Memory that ZFS gives back does not count as used |
| Disks | Use per machine and per mount. Bind mounts, subvolumes and overlays are counted once. Network storage is left out |
| Disk health | Life left, hours, data written, bad sectors, temperature |
| Pools | RAID, ZFS and btrfs with several disks: state, rebuild progress, last check, errors |
| Network | Download and upload of the real network cards |
| Power | Intel and AMD processors, Raspberry Pi 5, servers with a power meter |
| Graphics card | Use of NVIDIA, AMD and Intel cards |
| System | Name, version, kernel, model, chip, USB and serial devices, last boot, reboot needed |
| Jobs | systemd timers and cron jobs, with the result of the last run |
| Services | Services that failed |

The question "consumers" lists the programs that use the most memory and processor time.

## How it reads

One shell script stays open per machine and prints a few lines every 15 seconds. It starts two small programs per round and writes nothing to the disk. Disks, pools and fans are read once a minute, timers every five minutes, the rest once an hour.

Measured on a PC: 5 ms of processor time and 4 KB per round in an Alpine container, 16 ms on a laptop with 32 threads and two graphics cards.

Disks that sleep stay asleep:

- Disk health is read every 6 hours, and only from disks that are awake.
- The temperature of a hard disk is read only after the disk was used.
- A graphics card that is switched off to save power is not asked.

## What needs root

| Value | Without root |
|---|---|
| Disk health | Not shown, unless the user may run `smartctl` with `sudo` |
| Power of the processor | Not shown on most systems |
| Cron jobs of other users | Not shown |

Disk health also needs the program `smartctl`, from the package `smartmontools`.

## What it can change

Reboot and shut down a machine, start, stop, enable and disable a timer, start a disk test, start and stop a check of a pool, restart a failed service. Each of these needs root on the machine.

## Settings

| Setting | Default |
|---|---|
| Interval | 15 seconds |
| Disk health | On |
| System jobs | Off. Timers that come with the system, such as `fstrim` and `logrotate`, stay hidden unless they fail |

## Limits

- Linux and FreeBSD are tested. macOS is written from its manuals and not tested yet. Windows is not supported.
- The power of a Raspberry Pi 5 is the sum of its power chip. What USB devices use is not in it.
- The use of an Intel graphics card is the time that it was awake.
- A container sees the disks, fans and power of its host. Those values are left out.
