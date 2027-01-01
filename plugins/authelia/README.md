# Authelia

Sign-ins, failed sign-ins and the state of Authelia. Addresses with their own rule show if they need a password or two-step login.

## Connect

| Field | Value |
|---|---|
| Address | The address of Authelia, for example `http://192.0.2.10:9091` |
| Container | Optional. Only when there are several |

There is no key. Authelia has no API for administrators, so this plugin uses two other ways:

- **Metrics** for sign-ins. They are off by default. Turn them on with `telemetry.metrics.enabled: true`. The site reads port 9959, and when that is closed it asks inside the container.
- **The container** for the version and the rules. The Docker host or cluster that runs Authelia has to be connected. Only the part `access_control` of the configuration is read, so secrets stay where they are.

## What it reads

| Data | How often |
|---|---|
| State and sign-ins | 1 minute |
| Version and rules | 30 minutes |

## Good to know

- Failures count wrong passwords, passkeys and codes of the second step.
- Only rules for one exact address count, without `resources`, `methods`, `query` or `networks`. A rule for `*.example.com` says nothing about which of those addresses really use Authelia.
- Authelia starts counting at zero after a restart. The site adds it up.
- The number of users and who has no two-step login are missing. Authelia only gives these together with the secrets of the codes. With LLDAP as the source of users, connect LLDAP as well.

## Tested with

Authelia 4.39.28 in a container on 2027-01-01: a right and a wrong password, metrics on and off, and the script inside the container with a configuration of three rules.

Sources: [metrics](https://www.authelia.com/reference/guides/metrics/), [access control](https://www.authelia.com/configuration/security/access-control/), [API](https://github.com/authelia/authelia/blob/v4.39.28/api/openapi.yml).
