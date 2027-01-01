# CrowdSec

Blocked addresses with country, network and reason, how many attacks there were, and if the blocks are applied. Addresses can be blocked and unblocked.

## Connect

| Field | Value |
|---|---|
| Address | The address of the Local API, for example `http://192.0.2.10:8080` |
| Machine name, password | Of a machine in CrowdSec, not the key of a bouncer |
| Container | Optional. Only when there are several |

When the Docker host or cluster is connected, the site can make the machine `labstead` itself after a yes. It runs `cscli machines add` in the container. Running it again gives the machine a new password.

**What the machine can do:** read alerts, and add and remove blocks. CrowdSec has nothing smaller that sees alerts.

Outside a container, CrowdSec only listens on the machine itself. Change `listen_uri` in `/etc/crowdsec/config.yaml` to an address in the home network.

## What it reads

| Data | How often | How |
|---|---|---|
| Blocked addresses and attacks | 1 minute | 2 requests. The first one is about 4 KB for each alert that still blocks |
| Bouncers, size of the block lists, version | 5 minutes | `cscli` and the metrics inside the container |

## Good to know

- An address that attacked in several ways is shown once, with the newest reason and the latest end.
- The 200 newest alerts that still block are read.
- Attacks are alerts from own logs. Blocks by hand and lists of others do not count. The size of those lists is a number of its own.
- The state is "Degraded" when no bouncer is connected, or when none has asked for blocks in the past hour. Then CrowdSec finds attacks, but nothing stops them.
- Without access to the container, bouncers, block lists and version are missing. The Local API does not tell them.
- Blocking by hand takes 4 hours when no time is given, as with `cscli`.
- A block that is only simulated is left out.

## Tested with

CrowdSec 1.8.3 in a container on 2027-01-01, without its online service: password guessing in a log of SSH, blocks of an address, a range and a country, unblocking all three, and making the machine with the command. Block lists and a bouncer that answers are tested with made-up answers.

Sources: [API](https://github.com/crowdsecurity/crowdsec/blob/v1.8.3/pkg/models/localapi_swagger.yaml), [filters](https://github.com/crowdsecurity/crowdsec/blob/v1.8.3/pkg/database/alertfilter.go), [machines](https://docs.crowdsec.net/docs/local_api/authentication/).
