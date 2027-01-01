# First start

The setup takes a few minutes. It only reads. Nothing in the homelab changes until a step is confirmed, and every step except the account can be skipped.

![The setup](../../.github/media/setup.webp)

| Step | What happens |
|---|---|
| Account | Makes the owner, with a passkey or a password. Passkeys need HTTPS or `localhost` |
| Platform | Shows if Docker, Podman or Kubernetes was found. When it was found but cannot be used, it shows the reason and the line to add |
| Discovery | Lists machines, apps and devices. Another machine can be added with SSH, Docker or Proxmox VE |
| Import | Only there when another dashboard, monitor or container manager was found. See [Switching](switching.md) |
| Plugins | Plugins that fit what was found are already on |
| Credentials | Asks for the key of each app that needs one, with the place where to find it. A key that is found in the settings of a running app can be used with one click |
| Updates | Manual updates, built-in updates, or the service that does it now. See [Updates](updates.md) |
| Assistant | Optional. **No AI** removes it from the site |
| Pages | The pages that fit what is connected, and the accent color |

## The setup code

Sometimes the site asks for a code first. It is in the log, see [The first account](access.md#the-first-account).

## Afterwards

Everything can be changed later, in the menu behind the letter at the bottom right: **Settings**, **Users and access**, **Plugins** and **Install app**.

New apps are found by themselves. The title of the first page then says so.

## Look around without installing

The demo shows a made-up home. Actions work and change nothing real.

```sh
docker run --rm -p 7456:7456 -e LABSTEAD_DEMO=1 ghcr.io/silkepilon/labstead:latest
```
