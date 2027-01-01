# Glances

Shows a machine that runs [Glances](https://nicolargo.github.io/glances/): processor, load, memory, swap, disk, network, temperature and graphics card.

## Connect

Start Glances with its web server: `glances -s` in version 5, `glances -w` in older ones. Then enter its address, usually port 61208. A password is only needed when Glances was started with one. The user is `glances` unless it was changed.

It is the same machine as in Docker, Proxmox VE or Tailscale when the name or address fits. In a container Glances only sees the name of the container, so start it with `--pid host --network host`.

Glances changes nothing, so this plugin has no buttons.

## Tested with

| Version | How |
|---|---|
| 5.0.1 and 4.5.11 | Real servers in containers, 2027-01-01 |

Version 3 has the same answers as 4 in its source, but was not tried.

## Missing

- Containers and processes. The Docker plugin shows containers better.
- Glances does not tell if a machine is virtual, so it counts as physical until another plugin knows better.

## Sources

- [API of Glances](https://github.com/nicolargo/glances/blob/master/docs/api/restful.rst)
