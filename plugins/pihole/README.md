# Pi-hole

Ad blocking and DNS queries of a Pi-hole. Works with version 6 and version 5.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface without `/admin`, for example `http://192.0.2.10` |
| App password | Created in *Settings*, *Web interface / API*. The normal password works too, but not with two-factor login |

With version 5 the second field is the API token from *Settings*, *API*. Without a password in Pi-hole it stays empty.

Pi-hole has no key that can only read. An app password cannot change the settings of Pi-hole, unless `webserver.api.app_sudo` is on.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Ad blocking | 30 seconds | 3 small ones |
| Devices that sent queries, 200 at most | 2 minutes | 1 |
| Problems that Pi-hole reports about itself | 15 minutes | 1 |
| Updates, when Pi-hole does not run in a container | 6 hours | 1 |

Pi-hole counts the last 24 hours. The plugin makes a number out of it that only rises, so the history stays right. The time before the plugin was there, up to 7 days, comes from the database of Pi-hole.

## Actions

Pause for some time or until resumed, resume, update block lists, allow or block one domain, and resolve a problem. `*.example.com` stands for a domain and everything below it.

An update of Pi-hole itself is shown, but has to be installed with `pihole -up`.

## Version 5

Shows counts, domains and devices by number of queries, and can pause and allow. Its API has no devices with hardware addresses in use here, no problems, and cannot update the block lists. Why a domain is blocked is only known for the domains that were blocked most.

## Tests

Tested on 2027-01-01 with the containers `pihole/pihole:2026.11.0` (version 6.6) and `ghcr.io/pi-hole/pihole:2024.07.0` (version 5.18.3). Problems, updates and a blocked name behind another name are tested with answers in the shape of the API description.

Groups are not looked at: a rule or list counts when it is on, also when it is only for some devices.

Sources: [API of version 6](https://docs.pi-hole.net/api/), [its description](https://github.com/pi-hole/FTL/tree/master/src/api/docs/content/specs).
