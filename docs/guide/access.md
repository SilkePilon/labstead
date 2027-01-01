# Access

Who can open the site, and what each person, agent and the assistant may do.

## The first account

The first person to open a new site makes the owner account. There is one owner, and the owner can do everything.

Sometimes the site asks for a setup code. It is in the log:

```sh
docker compose logs labstead
kubectl logs -n labstead deploy/labstead
```

The site asks for the code when it cannot be sure that a visitor is at home:

- 30 minutes after the start. Restart to get a new period and a new code.
- On Kubernetes.
- When the visitor comes from the internet, or opens a name that is not clearly a home address.

## Ways to sign in

| Way | Works on | Good to know |
|---|---|---|
| Passkey | HTTPS, or `localhost` | The safest way. Needs a name such as `labstead.home.example`, not an IP address |
| Password | Every address | 12 characters or more |
| Sign-in provider | Every address | One account for many apps, see [below](#sign-in-provider) |

An account can have several passkeys and one password. They are under **Account** in the menu behind the letter at the bottom right. The last way to sign in cannot be removed.

### Passkeys need HTTPS

Browsers only allow passkeys on HTTPS. On `http://192.168.1.20:7456` the site only offers a password. Put a proxy with a certificate in front to use passkeys, see [Installing](../../deploy/README.md#behind-a-proxy).

A passkey belongs to one name. A passkey made on `labstead.home.example` does not work on `lab.home.example`. After a change of name, sign in with a password or a [login code](#getting-back-in), and add a new passkey.

Without HTTPS a password travels over the network in plain text. That is a risk on a network that others use too. Never open the site to the internet without HTTPS.

### A new address

When someone opens the site at a new name, such as a domain that was just added, it shows **Allow address** after signing in. Someone with "Manage access" has to confirm it once. This protects against websites that try to reach the site through your browser.

Names and addresses that only exist at home need no confirmation. That is every private IP address, every name without a dot, and names that end in `.local`, `.lan`, `.home` or `.internal`. The address in `LABSTEAD_URL` is always allowed.

### Too many attempts

After 8 wrong passwords in 5 minutes from one place, signing in waits a few minutes. Passkeys keep working.

## Invite someone

Open **Users and access** and choose **Invite user**. Enter a name, choose a level and, for a guest, the apps. Then send the link.

- The link works once and for 24 hours. After that, make a new one for the same account.
- It ends in a passkey or a password.
- With a [sign-in provider](#sign-in-provider), an invite with a mail address is accepted by signing in there. No link is needed.

An account can be paused. That ends all its sessions at once, and it can be undone.

## Levels

Pick a level first. Most accounts need nothing else.

| | Allowed | Requires approval |
|---|---|---|
| **People** | | |
| Guest | View status | |
| Member | View status, edit pages, control devices, approve requests, mute alerts, run jobs, restart apps | |
| Admin | Everything | |
| **Assistant** | | |
| Read only | View status, read logs | |
| Require approval | View status, read logs, edit pages, propose changes | All other changes |
| Full access | All changes | Delete data, open terminal, read secrets |
| **Agents** | | |
| Read only | View status, read logs | |
| Propose changes | View status, read logs, edit pages, propose changes | |
| Full access | Everything except add plugins, delete data, open terminal and read secrets | |

Everything else is blocked. The assistant and agents can never manage access.

A single permission can differ from the level. That is an exception. A new level removes all exceptions.

### What the permissions mean

| Permission | Name in the API | What it allows |
|---|---|---|
| View status | `status` | See apps, machines, numbers and events |
| Read logs | `logs` | Read logs and log errors, which can hold personal data. Also shows coding agents and the folders on a disk |
| Edit pages | `pages` | Add, move and remove widgets. Also shows the list of addresses |
| Control devices | `devices` | Lights and switches. Also shows phones, laptops and cameras |
| Approve requests | `requests` | Movies and series. Also shows who is watching, and downloads |
| Mute alerts | `alerts` | Stop the reminders of an alert |
| Run jobs | `jobs` | Start a scheduled job now |
| Propose changes | `propose` | Prepare a change that somebody else approves |
| Restart apps | `restart` | Start, stop and restart apps |
| Install updates | `updates` | Install, schedule and roll back updates |
| Install apps | `install` | Install apps from the catalog |
| Change apps | `change` | Change settings of apps, such as memory and variables |
| Restart machines | `machines` | Restart and switch off machines |
| Delete data | `delete` | Remove apps and their data |
| Open terminal | `shell` | Run commands in an app or on a machine |
| Read secrets | `secrets` | Show the value of a secret variable |
| Add plugins | `plugins` | Add plugins and connections |
| Manage access | `access` | Accounts, permissions and all settings |

"Read logs" shows everything personal in the table as well, such as phones and who is watching.

### Only some apps

An account can be limited to chosen apps. It then sees those apps and what belongs to them. Machines, other apps and everything that is not part of an app are left out, as if they do not exist. Such an account cannot change pages.

## Sign-in provider

The site works with every provider that supports OpenID Connect. The owner sets it up in the settings under **Sign-in**. These values are needed:

| Value | What |
|---|---|
| Name | Shown on the button, for example Pocket ID |
| Issuer | The address of the provider, see below |
| Client ID and secret | Made in the provider |
| Callback address | `https://labstead.home.example/api/auth/callback/oidc`. Copy it from the settings and enter it in the provider |
| New people | The level of somebody without an account: guest, member, admin, or nobody |
| Passwords | Off: only the owner can still use a password |

How someone is recognized:

1. Somebody who signed in with the provider before gets the same account.
2. Otherwise the mail address decides. It has to be the one of an account, and the provider has to say that it is verified.
3. Otherwise a new account is made with the chosen level. With "nobody", signing in is refused.

Add the mail address to the accounts first, in **Users and access**. Otherwise the provider makes a second account, or refuses.

The password of the owner keeps working, so a broken provider never locks everyone out.

### Authelia

Make a secret. The password goes into Labstead, the digest into Authelia.

```sh
docker run --rm authelia/authelia:latest authelia crypto hash generate pbkdf2 \
  --variant sha512 --random --random.length 72 --random.charset rfc3986
```

Add the client to the [configuration of Authelia](https://www.authelia.com/configuration/identity-providers/openid-connect/clients/):

```yaml
identity_providers:
  oidc:
    clients:
      - client_id: labstead
        client_name: Labstead
        client_secret: '$pbkdf2-sha512$...'
        authorization_policy: two_factor
        require_pkce: true
        redirect_uris:
          - https://labstead.home.example/api/auth/callback/oidc
        scopes: [openid, profile, email]
```

The issuer is the address of Authelia, such as `https://auth.home.example`.

### authentik

1. Make an application with an OAuth2/OpenID provider.
2. Enter the callback address as a redirect URI, with **Strict**.
3. The issuer is `https://authentik.home.example/application/o/<slug>/`, with the slug of the application.

Since version 2025.10, authentik says that [mail addresses are not verified](https://docs.goauthentik.io/add-secure-apps/providers/oauth2/verify-email-address/). Nobody is then recognized by mail address. If you trust the addresses in authentik:

1. Open **Customization**, **Property Mappings** and create a **Scope Mapping** with the scope name `email` and this expression:

   ```python
   return {
       "email": request.user.email,
       "email_verified": True,
   }
   ```

2. Open the provider. Under **Scopes**, replace the default `email` mapping with the new one.

### Pocket ID

1. Open **Administration**, **Clients** and choose **Add client**.
2. Enter a name and the callback address.
3. Copy the client ID, the secret and the issuer. The issuer is the address of Pocket ID, such as `https://id.home.example`.
4. On the **Access** tab, choose who may sign in.

Pocket ID also has to say that a mail address is verified. Open the user under **Administration**, **Users** and turn on **Email address is verified**. For new users, set [`EMAILS_VERIFIED`](https://pocket-id.org/docs/configuration/environment-variables).

### When it does not work

The sign-in page then shows the reason.

| Reason | Cause |
|---|---|
| No account has this mail address | The mail address is not known here, and new people are not allowed |
| The sign-in provider did not verify the mail address | The provider does not say that the mail address is verified |
| Access is paused | The account is paused |
| The sign-in provider could not sign in | The log of Labstead has the reason. Often the secret or the callback address is wrong |

## Agents

Coding agents such as Claude Code can use the site through [MCP](https://modelcontextprotocol.io). Every agent is an account with its own level. Start with "Read only" or "Propose changes".

Open **Users and access** and choose **Connect agent**. It shows the command for the chosen agent, and follows the steps until the agent is connected. Agents only work while the assistant is on in the settings. When it is off, the site refuses all of them.

The address is the address of the site with `/mcp` behind it.

### Sign in with the browser

This works on HTTPS and on `localhost`. Run the commands, sign in, and confirm the name and level of the agent. Only someone with "Manage access" can confirm.

Claude Code:

```sh
claude mcp add --scope user --transport http homelab https://labstead.home.example/mcp
claude mcp login homelab
```

Codex:

```sh
codex mcp add homelab --url https://labstead.home.example/mcp
codex mcp login homelab
```

Antigravity asks for the sign-in in its own window:

```sh
agy mcp add --type http homelab https://labstead.home.example/mcp
```

Other agents need the address, and "HTTP" or "Streamable HTTP" as the type.

### Use a token

On a plain `http://` address the agent uses a token instead. Choose **Create token** under **Connect agent**. The token is part of the command and is shown once.

Claude Code:

```sh
claude mcp add --scope user --transport http homelab http://192.168.1.20:7456/mcp \
  --header "Authorization: Bearer plt_..."
```

Codex reads the token from a variable:

```sh
export HOMELAB_TOKEN=plt_...
codex mcp add homelab --url http://192.168.1.20:7456/mcp --bearer-token-env-var HOMELAB_TOKEN
```

Antigravity:

```sh
agy mcp add --type http --header "Authorization: Bearer plt_..." homelab http://192.168.1.20:7456/mcp
```

Pause or remove the agent to stop it. That works at once.

## Access tokens

Access tokens are for scripts of your own and for Prometheus. Make them under **Account**. A token can only read, and it sees what your account sees. See [API](../develop/api.md).

## Getting back in

**Someone else lost their passkey or password.** Someone with "Manage access" opens the account in **Users and access** and chooses **Create login link**. The link works once and for 1 hour, and asks for a new passkey or password. The code at the end of the link can also be typed on the sign-in page, under **Use a login code**.

**The owner is locked out.** Run this on the server:

```sh
docker compose exec labstead labstead reset-login
kubectl exec -n labstead deploy/labstead -- labstead reset-login
```

It prints an address that works once and for 1 hour. Put a name behind it for another account, for example `reset-login Sam`.

**A device is lost.** Sign in on another device, open **Account**, remove its passkey, and choose **Sign out everywhere**.

## Log

Everything that people, agents and the assistant do is kept for a year. Someone with "Manage access" finds it under **Log** in the menu, by day, with a filter and a search.
