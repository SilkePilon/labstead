# authentik

Sign-ins, failed sign-ins, users without two-step login, and the state of the workers and outposts of authentik. Addresses of apps behind authentik show "Single sign-on".

## Connect

| Field | Value |
|---|---|
| Address | The address of authentik, for example `https://auth.example.com` |
| API token | A token with the intent *API Token*. An app password does not work |

The command in the guide makes a role, a service account and a token, all with the name `labstead`. Run it in the folder of the compose file. On Kubernetes, run the part from `ak shell` in the pod of the worker.

**What the token can do:** read, with these rights.

| Right | For |
|---|---|
| `authentik_events.view_event` | Sign-ins and failed sign-ins |
| `authentik_core.view_user` | Number of users |
| `authentik_stages_authenticator_totp.view_totpdevice` and the same for `webauthn`, `duo`, `sms` and `email` | Users without two-step login |
| `authentik_core.view_application`, `authentik_providers_proxy.view_proxyprovider` | Apps and their addresses |
| `authentik_outposts.view_outpost` | State of the outposts |
| `authentik_rbac.view_system_info` | State of the workers |

Without the last two everything else still works. To disable and enable users, also give the role `authentik_core.change_user`.

## What it reads

| Data | How often | Requests |
|---|---|---|
| State, version, parts, sign-ins | 1 minute | 4, and 1 for each outpost that is in use |
| Users | 1 hour | 6, and 1 more for every 100 users |
| Apps | 30 minutes | 2 |

Events come with the name that was entered and the address. The last 20 failed sign-ins are shown to people who may see logs. The charts go back 60 days, in steps of 6 hours.

## Good to know

- A user with a code app, passkey, security key, Duo, text message or email code has two-step login. Recovery codes alone do not count. For users who come from another service, such as Google, authentik does not know if they use it there.
- Service accounts are not counted as users.
- An address shows "Single sign-on" when it belongs to a proxy provider with an outpost, or when it is the start address of an app with its own provider. A provider for a whole domain is left out, because authentik does not know which addresses use it.
- An outpost without providers is not shown.

## Tested with

authentik 2026.11.1 in a container on 2027-01-01, with a token from the command in the guide: sign-ins, wrong passwords, a code app, an outpost that is offline, disabling a user with more rights, and a wrong token.

Sources: [API](https://github.com/goauthentik/authentik/blob/version/2026.11.1/schema.yml), [rights](https://docs.goauthentik.io/users-sources/access-control/manage_permissions/).
