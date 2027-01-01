# Netdata

Machines that [Netdata](https://learn.netdata.cloud) watches: processor, load, memory, swap, disk, network and temperature, with their history and raised alerts.

## Connect

Enter the address, usually port 19999. Netdata itself has no password. Fill in a user and password only when a proxy in front of it asks for them.

With several machines, connect the [parent](https://learn.netdata.cloud/docs/netdata-parents) they send their values to. All of them are then there with one connection. A Netdata that only works through Netdata Cloud, with *bearer protection* on, cannot be connected.

A machine is the same one as in Docker, Proxmox VE or Tailscale when its name fits. In a container Netdata needs the name of the machine, with `--hostname` or the network of the host.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine: live values of all machines together | 15 seconds | 1 |
| Machine: disks, temperature, system, start | 1 minute | 4 |
| Issue: raised alerts | 30 seconds | 1 |
| History of a machine | When a chart is opened | 1 per chart |

- The number of requests stays the same with more machines.
- Waiting for disks does not count as work of the processor.
- The same disk at several places counts once, and network storage does not count.
- A machine that stopped sending values is offline. A short-lived one, marked in Netdata as ephemeral, is stopped.

It changes nothing.

## Tested with

Netdata 2.13.2 in containers, on 2027-01-01: a parent with a child, the child switched off, two alerts, the temperature of a real processor, and history of a few minutes. The speed of the network was only 0 there, so its unit comes from the answer of Netdata (kilobits per second). Version 1.40 has the same API in its documentation and was not tried.

## Missing

- Muting alerts. Netdata needs the key in a file on its machine for that.
- Graphics cards and containers.

Source: [API](https://github.com/netdata/netdata/blob/master/src/web/api/netdata-swagger.yaml).
