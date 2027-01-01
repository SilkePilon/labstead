# NextDNS

Ad blocking and DNS queries of one NextDNS profile. Add a second connection for a second profile.

## Connect

| Field | Value |
|---|---|
| API key | At the bottom of the *Account* page |
| Profile | The ID or name of a profile. The first one when left out |

NextDNS has one key for everything in the account. In a profile that somebody else shared as *viewer* nothing can be changed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Ad blocking | 2 minutes | 2 |

Only counts are read. The log is only searched for one domain, when somebody asks why that domain is blocked. Up to 30 days before the plugin was there come from the statistics of NextDNS.

## Actions

Allow or block one domain, with everything below it. The API of NextDNS cannot pause blocking or update lists.

## Tests

NextDNS is a cloud service with accounts, so this is not tested with a real account. The tests use the answers from the official API description of 2027-01-01. Only the answer to a wrong key comes from the real service.

Source: [NextDNS API](https://docs.nextdns.io/api-reference/quickstart).
