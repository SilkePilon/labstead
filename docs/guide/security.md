# Security

## What the Docker socket means

Whoever can use the Docker socket can start a container with every folder of the machine in it. That equals root. This is true for every tool that restarts or updates containers.

Writing `:ro` behind the mount does not change that. It protects the file, not what is asked through it.

So treat the login of Labstead like the login of the machine:

- Use a passkey, or a long password that is used nowhere else.
- Give other people the level they need, and not more. See [Levels](access.md#levels).
- Do not open the site to the internet without HTTPS. A VPN is the better way from outside.

## Give it less

| Wanted | Do |
|---|---|
| Only looking, on Docker | [socket-proxy.yaml](../../deploy/compose/socket-proxy.yaml). Variables of containers stay visible, also passwords in them |
| No root on the machine | [Docker without root](../../deploy/README.md#docker-without-root) |
| Less on Kubernetes | The [values of the chart](../../deploy/README.md#rights). Secrets, terminals, nodes and installing are off |
| No port-forward on Kubernetes | Leave `pods/portforward` out of the [role of the account](install.md#outside-of-the-cluster) |
| Only looking, on Proxmox VE | The token of [Read only](../../plugins/proxmox/README.md#read-only) |
| A limited user for SSH | The [command of the SSH plugin](../../plugins/ssh/README.md#connect-with-a-limited-user) |

## The container

It has a read-only file system, no `privileged`, and runs as a normal user after the start. Work that needs more, such as reading temperatures or installing system updates, happens in a helper container. It is only started when the plugin for it is on.

## Keys

- Stored keys and passwords are encrypted. The key for that is `secret.key` in the data folder, or `LABSTEAD_SECRET`.
- They are never sent back to the browser, and never in `homelab.yaml`.
- Somebody with both the database and `secret.key` can read them. Protect the data folder and its copies.

## Plugins

Every plugin runs in its own sealed box. It cannot read files, other plugins or keys, and only reaches the addresses of its connection and the ones it names. Each permission can be allowed, asked for or blocked in the window of the plugin.

Only add a plugin from somebody you trust. It can still misuse the service it is connected to.

## What leaves the network

There is no account and nothing is measured. Labstead itself connects to:

| To | For | Off with |
|---|---|---|
| Registries of the images in use, GitHub | New versions and release notes | `LABSTEAD_OFFLINE` |
| `1.1.1.1`, `8.8.8.8` or `9.9.9.9` | Every 30 seconds, to see if the internet works | `LABSTEAD_OFFLINE` |
| jsDelivr | Logos that are not included | `LABSTEAD_LOGOS=off` |
| The address of an app without a logo | The icon of its website, every two weeks | **Website icons** in the settings |
| The address of an icon in a label, an annotation or a chart | The same icon | **Website icons** in the settings |
| The push service of the browser | Push messages, encrypted | Push messages off |
| The chosen AI provider | Questions to the assistant | Assistant off |

Plugins connect to their own services.

### Icons of websites

An app without a logo gets the icon of its own website. Labstead opens that page like a browser does, with these limits:

- Only `GET` requests, without cookies or keys. At most 512 KB of the page and 256 KB per icon, 5 seconds per request.
- Only the addresses of the app itself. A page that leads to another host, such as a sign-in page, is not followed.
- No icon service and no search engine is asked.
- With `LABSTEAD_OFFLINE` only private addresses are visited. A certificate that is not trusted is accepted on private addresses only.
- The type of a file is read from its content. Scripts are taken out of SVG files, and every icon is served with a policy that blocks scripts.
- Only people who are signed in can load these icons.

They are in `logos/` in the data folder, with names that start with `site-`.

## Report a problem

See [SECURITY.md](../../SECURITY.md).
