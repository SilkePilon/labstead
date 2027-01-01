# Longhorn

Shows how healthy Longhorn volumes are and why not.

## What it shows

- On each volume: healthy, rebuilding with its progress, degraded or failed, with the number of copies and the reason. For example *The copy on rack-3 failed* or *Not enough space for another copy*.
- Free space of the Longhorn disks of every machine, and why a disk takes no new copies.
- Volumes that no app or claim belongs to.
- Packages and kernel modules that Longhorn misses on a machine.

The used space of a mounted volume comes from the Kubernetes plugin. The size on disk also holds old blocks and snapshots, so it is only shown for volumes that are not in use.

## What it can do

- Rebuild copies. Failed copies are removed, so Longhorn makes new ones right away. It refuses when no healthy copy is left.
- Delete volumes that nothing uses.

Volumes are expanded through the Kubernetes plugin.

## Connect

Turn on the Kubernetes plugin. This plugin uses its connection. It needs `get`, `list` and `watch` on `longhorn.io`, and `delete` on `replicas` and `volumes` for the two actions.
