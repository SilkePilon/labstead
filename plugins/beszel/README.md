# Beszel

Every system in [Beszel](https://beszel.dev): values with their history, containers, disk health and raised alerts.

## Connect

Create an API key under Settings, API Keys. A key has the rights of its user.

| User | What it gives |
|---|---|
| The own account | Everything that account sees |
| A user with the role `readonly` | The same, without the right to change anything. An admin has to share the systems with this user first |

A Beszel without API keys works with an email address and password.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine | 1 minute, as often as Beszel measures | 2, and 1 more every 30 minutes |
| App and part: containers | 1 minute | 3 |
| Issue: raised alerts | 1 minute | 1, and 1 more when there is one |
| Disk | 15 minutes | 1 |
| History of a machine, up to 30 days | When a chart is opened | 1 |
| Logs of a container | When they are opened | 1 |

- Containers are grouped into apps in the same way as in the plugin Docker. When that plugin shows a machine already, its containers are left out here.
- A disk is joined with the same disk of other plugins by its serial number, and its problems are described in the same words as in Scrutiny.
- Alerts belong to a user in Beszel. The ones of the user of the key are shown. That a system is down is already visible at the machine.
- A paused system is stopped.

It changes nothing.

## Tested with

Beszel 0.22.0 with a real agent and a small Docker host in containers, on 2027-01-01: a read-only user with a key and with a password, containers, history, logs and wrong keys. The disks and the alert were put in by hand through the API. Graphics cards are only tested with made-up answers.

## Missing

ZFS pools, network checks, services of systemd and guests of Proxmox VE. Logs cannot be followed live.

Sources: [REST API](https://beszel.dev/guide/rest-api), [its code](https://github.com/henrygd/beszel/tree/main/internal).
