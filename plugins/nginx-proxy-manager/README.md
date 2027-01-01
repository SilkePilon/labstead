# Nginx Proxy Manager

Which address leads to which app, and the certificates of these addresses. NPMplus works too.

## Connect

| Field | Value |
|---|---|
| Address | The page of Nginx Proxy Manager, for example `http://192.0.2.10:81`. NPMplus uses `https://` |
| Email, password | A user of Nginx Proxy Manager |

There are no API keys. Make an own user for this site without Administrator, with All Items and View Only. Choose Manage only for what may be changed here. A user with two-factor login cannot sign in, because it would need a new code each time.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Route | 1 minute | 4: proxy hosts, redirection hosts, streams and access lists |
| Certificate | 1 hour | 1 |

- Every name of a proxy host is an own route. 404 hosts are left out.
- A route is down when nginx refuses its configuration. The program does not check if the app behind it answers.
- An access list with users is shown as a password. `auth_request` in the custom configuration, as for Authelia and Authentik, is shown as single sign-on. Of an access list with only addresses, the protection is not known.
- Nginx Proxy Manager does not know if a router forwards its ports. So a route is only called local when its name only exists at home. Otherwise the exposure is left out, until the site proves it itself.
- NPMplus writes times in its own time zone, so the end of a certificate can be a few hours off there.
- The answer with the certificates can contain the certificate itself. It is not used and not kept.

## Actions

- Turn an address on and off. This works for the whole entry, so its other names stop too.
- Renew a certificate of Let's Encrypt. Other certificates cannot be renewed by the program.

## Tested with

- Nginx Proxy Manager 2.17.1 in a container on 2027-01-01, with a user that may only look, an administrator and a wrong password.
- NPMplus 2026-12-19-r1 in a container on the same day, with an administrator, an access list and Authelia in front of a host.
- Two-factor login is tested with a made-up answer.
- Renewing is tested with a made-up answer, because a real certificate needs a public domain.

Sources: [API](https://github.com/NginxProxyManager/nginx-proxy-manager/tree/develop/backend/schema), [NPMplus](https://github.com/ZoeyVid/NPMplus/tree/develop/backend).
