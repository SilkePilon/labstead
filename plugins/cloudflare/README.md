# Cloudflare

Tunnels with their public addresses, how these are protected, the traffic of every domain and its certificates.

## Connect

Only an API token is needed. The button in the guide opens the page of Cloudflare with four permissions filled in. Cloudflare has no name for the tunnel permission in such a link, so that one has to be added by hand.

| Permission | Scope | For |
|---|---|---|
| Zone Read | Domain | The list of domains. Always needed |
| Cloudflare Tunnel Read | Account | Tunnels and their addresses |
| Access: Apps and Policies Read | Account | How an address is protected |
| Analytics Read | Domain | Requests, visitors, errors and blocked requests |
| SSL and Certificates Read | Domain | Certificates |
| DNS Read | Domain | Only for tunnels with a configuration file, see below |

What the token may not read is left out. Everything is read only.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Tunnel | 1 minute | 1 for each account |
| Route | 10 minutes | 1 for each tunnel, and the list of Access |
| Site | 15 minutes | 2 for every 10 domains |
| Certificate | 6 hours | 1 for each domain |

- Cloudflare does not know the addresses of a tunnel that is set up with a file on the machine. They are found in the DNS records, when the token may read those.
- Every address of a tunnel is public, because Cloudflare serves it to the internet.
- A rule of Access is shown as single sign-on. A rule that lets everybody pass is shown as no protection. A login inside the app is not known here.
- Visitors are what Cloudflare calls visits. The numbers are samples, and they start with the day before the connection was made.
- Blocked requests are events of the firewall with the action `block`, at most 1,000 for each domain in 15 minutes. This works on the free plan.

## Actions

None. Changing something would need a token with more rights.

## Tested with

There was no account to test with. A made-up account in the shape of the official API description is used instead, in `test/account.ts`: tunnels of both kinds, Access, analytics, certificates, several pages, and tokens with fewer rights. **It was not tested against Cloudflare itself.** The link that fills in the permissions was not tried either.

Sources: [API description](https://github.com/cloudflare/api-schemas), [token links](https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/), [permissions](https://developers.cloudflare.com/fundamentals/api/reference/permissions/), [analytics and its limits](https://developers.cloudflare.com/analytics/graphql-api/limits/).
