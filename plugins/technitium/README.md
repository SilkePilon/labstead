# Technitium DNS Server

Ad blocking and DNS queries of a Technitium DNS Server.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web console, for example `http://192.0.2.10:5380` |
| API token | Created in *Administration*, *Sessions*, *Create Token* |

The token has the rights of the user it was made for. A user that may only view *Dashboard* and *Settings* is enough to see everything. Pausing needs *Settings: Modify*, rules need *Allowed* and *Blocked*. What the user may not do is not offered.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Ad blocking | 30 seconds | 2 |
| The hours before the last one | 10 minutes | 1 |
| Updates, when the server does not run in a container that the site knows | 6 hours | 1 |

The server counts per minute and per hour. The plugin makes a number out of it that only rises, so the history stays right.

## Actions

Pause for some time or until resumed, resume, update block lists, allow or block one domain, and clear the cache. Updates are shown, but have to be installed by hand.

To tell why a domain is blocked, the plugin asks the server itself for that domain.

## Tests

Tested on 2027-01-01 with version 15.6.2, the download of the makers on the .NET image of Microsoft. Versions before 15 get the token in the address, as their API wants it. That part is tested with answers in the shape of the API description.

Missing: clusters count as separate servers, and devices with a DHCP lease are not shown.

Source: [API description](https://github.com/TechnitiumSoftware/DnsServer/blob/master/APIDOCS.md).
