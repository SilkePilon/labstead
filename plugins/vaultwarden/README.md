# Vaultwarden

State and version of Vaultwarden. With the admin token also the number of users, users without two-step login, and how many signed in lately. Nothing from a vault, and no names or email addresses of users.

## Connect

| Field | Value |
|---|---|
| Address | The address of Vaultwarden, for example `http://192.0.2.10:8222` |
| Admin token | Optional. The text that opens the page `/admin` |

**What the admin token can do:** change every setting, invite, disable and delete users, and switch off the two-step login of a user. It cannot open a vault. Vaultwarden has no smaller token, and this plugin only uses it to read the list of users. Leave it empty when the number of users is not worth that.

In many installations `ADMIN_TOKEN` is a hash that starts with `$argon2`. The hash does not work here, the text it was made from does.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| The app: state and version | 1 minute | 2, without a sign-in |
| Statistics: users, without two-step login, active in 30 days | 6 hours, only with the token | 2 |

Vaultwarden sends more with the list of users than the plugin needs: names, email addresses and encrypted account keys. The plugin counts and forgets them.

Vaultwarden allows 3 sign-ins on the admin page in 5 minutes. After several restarts of the site in a row, the number of users comes a few minutes later. People who are invited or disabled are not counted.

## Tested with

Vaultwarden 1.37.5 in the mock homelab, on 2027-01-01: without a token, with the token, and with too many sign-ins. A wrong token, and two-step login, are tested with made-up answers.

Sources: [admin page](https://github.com/dani-garcia/vaultwarden/wiki/Enabling-admin-page), [its code](https://github.com/dani-garcia/vaultwarden/blob/HEAD/src/api/admin.rs).
