# AdGuard Home

Ad blocking and DNS queries of an AdGuard Home server.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:3000` |
| User name, Password | The same as on the login page |

AdGuard Home has no keys and no accounts with fewer rights, so the plugin can do what the account can do.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Ad blocking | 30 seconds | 2 small ones |
| Size and age of the block lists | 30 minutes | 1 |
| Updates, when AdGuard Home does not run in a container | 6 hours | 2 |

AdGuard Home counts the last 24 hours. The plugin makes a number out of it that only rises, so the history stays right.

## Actions

Pause for some time or until resumed, resume, update block lists, and allow or block one domain. A rule for a domain also counts for everything below it, as in AdGuard Home itself. The other own rules stay as they are.

An update is installed by AdGuard Home itself. It cannot go back to the old version.

## Tests

Tested on 2027-01-01 with the container `adguard/adguardhome:v1.0.3`. Updates are tested with answers in the shape of the API description, because a container does not offer them. Statistics per day, as versions without the parameter `recent` give them, are tested the same way.

Not shown: devices. AdGuard Home only knows names for devices that were added by hand, and counts queries per device for the last 24 hours only. They are in the answer to the question for devices.

Sources: [API description](https://github.com/AdguardTeam/AdGuardHome/tree/master/openapi).
