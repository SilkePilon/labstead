# wg-easy

The clients of a WireGuard server that runs with wg-easy. Works with version 15 and 14.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:51821` |
| User name | The account. Left out with version 14 |
| Password | The password of the login page |

wg-easy has no keys. The API does not work for an account with two-factor login, so make one without it for this.

## What it reads

Clients every 30 seconds, with 1 request. A client is online when its last handshake is less than about 3 minutes old. WireGuard only makes handshakes while there is traffic, so a phone that does nothing shows as offline, unless its configuration has a persistent keepalive.

## Actions

Block, allow and remove a client, and with version 15 remove its end date.

## Tests

Tested on 2027-01-01 with the containers `ghcr.io/wg-easy/wg-easy:15` and `:14`, each with a real client, and every action in both. Version 15 only tells its version when it can reach the internet, so there that part is tested with a made-up answer.

Source: [API files of version 15](https://github.com/wg-easy/wg-easy/tree/master/src/server/api), [version 14](https://github.com/wg-easy/wg-easy/blob/v14/src/lib/Server.js).
