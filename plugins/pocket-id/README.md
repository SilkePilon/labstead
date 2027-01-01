# Pocket ID

Users, sign-ins and the number of apps that use Pocket ID. Addresses of these apps show "Single sign-on".

## Connect

| Field | Value |
|---|---|
| Address | The address of Pocket ID, for example `https://id.example.com` |
| API key | From *API Keys* in the settings for administrators |

**What the key can do:** since version 3, a key has scopes. `users:read`, `clients:read` and `audit-logs:read` are enough. With `users:write` the site can also disable and enable users. Before version 3 every key of an administrator can do everything.

When `STATIC_API_KEY` is set on the container, the site can read it from there after a yes. That key can change everything.

## What it reads

| Data | How often | Requests |
|---|---|---|
| Users, sign-ins, version | 1 minute | 3 |
| Apps | 30 minutes | 1 |

## Good to know

- Sign-ins with a passkey, with a login code and on another device count. Giving access to an app does not.
- Pocket ID does not write failed sign-ins in its log, so there is no number for them.
- Pocket ID works with passkeys, so there are no users without two-step login.
- Of more than 100 apps, the first 100 addresses are marked. The number of apps is complete.
- Disabling users works from version 3.

## Tested with

Pocket ID 3.6.0 and 2.19.3 in a container on 2027-01-01: a key with the three scopes, a static key, sign-ins with a login code, and disabling a user.

Sources: [API](https://pocket-id.org/docs/api), [scopes](https://github.com/pocket-id/pocket-id/blob/v3.6.0/backend/internal/authz), [events](https://github.com/pocket-id/pocket-id/blob/v3.6.0/backend/internal/auditlogs/model.go).
