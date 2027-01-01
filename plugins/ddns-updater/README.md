# DDNS Updater

Host names that follow the changing address of the home: if they have the current address, when it changed, and why an update failed.

## Connect

| Field | Value |
|---|---|
| Address | The page of DDNS Updater, for example `http://192.0.2.10:8000` |

There is no login. So keep the page inside the home network.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| DNS record | 2 minutes | 1 |

- DDNS Updater has no API, so the plugin reads the table of its page.
- The page shows the message of a failed update, and that can contain the token of the DNS provider. The plugin takes addresses and tokens out before it keeps the message.
- The time of the last change is rounded by DDNS Updater, to hours on the first day and to days later.

## Actions

Update now. This updates all records, because DDNS Updater cannot update a single one.

## Tested with

The image `ghcr.io/qdm12/ddns-updater` of 2026-11-12 in a container on 2027-01-01, with an own fake DNS provider for a good update, and a provider that could not be reached for a failed one.

Sources: [page](https://github.com/qdm12/ddns-updater/blob/master/internal/server/ui/index.html), [states](https://github.com/qdm12/ddns-updater/blob/master/internal/records/html.go).
