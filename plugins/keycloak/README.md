# Keycloak

Sign-ins, failed sign-ins, users without two-step login, and the apps of one realm. Addresses of these apps show "Single sign-on". For a second realm, make a second connection.

## Connect

| Field | Value |
|---|---|
| Address | The address of Keycloak, for example `https://auth.example.com` |
| Realm | The name of the realm, not its display name |
| Client ID, client secret | Of a client with *Client authentication* and *Service accounts roles* |

**What the client can do:** read. It needs three roles of `realm-management`:

| Role | For |
|---|---|
| `view-events` | Sign-ins and failed sign-ins |
| `view-users` | Number of users, and who has no two-step login |
| `view-clients` | Apps and their addresses |

To disable and enable users, also give it `manage-users`.

Since version 26.8 the client also needs the client scope `kc-admin-api`, as *Default*. Without it Keycloak refuses every request.

**For sign-ins**, turn on *Save events* in *Realm settings*, *Events*, *User events settings*. Keycloak has it off by default.

## What it reads

| Data | How often | Requests |
|---|---|---|
| Sign-ins | 1 minute | 2 |
| Users | 2 hours | 1 for every 100 users, and 1 for each user without a code app |
| Apps | 30 minutes | 1 |

## Good to know

- Codes from an app, passkeys and security keys count as two-step login. A realm with more than 200 users shows only the number of users, because Keycloak tells this for one user at a time.
- The first time, the last 1,000 events count. The charts go back as far as these.
- Disabled users and service accounts are not counted.
- An address comes from the home URL, root URL or redirect URI of a client. Addresses with a `*` in the name are left out.
- The version is missing. Keycloak only tells it to an administrator of the realm `master`.

## Tested with

Keycloak 26.8.4 in a container on 2027-01-01, with a client that has only the three roles: sign-ins, wrong passwords, a disabled user, a wrong secret, a client without the scope, and disabling a user with `manage-users`. Code apps and passkeys are tested with made-up answers.

Sources: [Admin API](https://www.keycloak.org/docs-api/latest/rest-api/index.html), [check of the scope](https://github.com/keycloak/keycloak/blob/26.8.4/services/src/main/java/org/keycloak/services/resources/admin/AdminRoot.java).
