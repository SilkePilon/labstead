# Documentation

## Using Labstead

| Page | What is in it |
|---|---|
| [Install](guide/install.md) | Docker, Podman, Synology, Unraid, Kubernetes, Argo CD, Flux, Proxmox |
| [Behind a proxy](guide/proxy.md) | Traefik, Caddy, Nginx Proxy Manager, Nginx, Cloudflare Tunnel |
| [First start](guide/first-start.md) | The setup, step by step |
| [Pages and widgets](guide/pages.md) | Adding, moving and sizing widgets |
| [Updates](guide/updates.md) | Rules, what is never done without asking, going back, databases |
| [Alerts](guide/alerts.md) | Limits, push messages, quiet hours |
| [Access](guide/access.md) | Accounts, passkeys, levels, sign-in providers, agents, tokens |
| [Assistant and agents](guide/assistant.md) | Models, permissions, costs, switching it off |
| [GitOps](guide/gitops.md) | Changes as commits and pull requests |
| [Switching](guide/switching.md) | From Homepage, Homarr, Portainer, Dockge, Uptime Kuma, Watchtower and others |
| [Configuration](guide/configuration.md) | Variables, `homelab.yaml`, the data folder, moving |
| [Security](guide/security.md) | What the Docker socket means, and how to limit it |
| [Troubleshooting](guide/troubleshooting.md) | What usually goes wrong |

Every plugin has its own page with what it shows, what it can do and how to connect it. They are in the folder of the plugin, for example [Docker](../plugins/docker/README.md), [Kubernetes](../plugins/kubernetes/README.md), [Proxmox VE](../plugins/proxmox/README.md) and [SSH](../plugins/ssh/README.md).

## Writing a plugin

Start with [Write a first plugin](plugins/first-plugin.md). [Plugins](plugins/README.md) lists the other pages.

## Working on Labstead

| Page | What is in it |
|---|---|
| [Contributing](../CONTRIBUTING.md) | How to report, suggest and change something |
| [Site](develop/site.md) | The Next.js app, its test server and checks |
| [API](develop/api.md) | Every call, live data and tokens |
| [Assistant](develop/assistant.md) | Tools, providers and evaluations |
| [Store](../store/README.md) | The format of an app that can be installed |
| [Image, compose files and chart](../deploy/README.md) | What is in them and why |
