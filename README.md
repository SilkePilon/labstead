<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset=".github/media/header-dark.png">
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/media/header-light.png">
    <source media="(prefers-color-scheme: dark)" srcset=".github/media/header-dark.webp">
    <img src=".github/media/header-light.webp" alt="Labstead" width="100%">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/SilkePilon/labstead/actions/workflows/check.yml"><img alt="Check" src="https://github.com/SilkePilon/labstead/actions/workflows/check.yml/badge.svg"></a>
  <img alt="GitHub License" src="https://img.shields.io/github/license/SilkePilon/labstead?color=4f86e8">
  <img alt="GitHub Last Commit" src="https://img.shields.io/github/last-commit/SilkePilon/labstead?color=4f86e8">
  <img alt="Processors" src="https://img.shields.io/badge/processors-amd64%20%7C%20arm64-4f86e8">
  <img alt="Node.js" src="https://img.shields.io/badge/node-26-4f86e8?logo=nodedotjs&logoColor=white">
</p>

<p align="center">
  <a href="#installation">Installation</a> |
  <a href="#first-start">First Start</a> |
  <a href="#what-it-does">What It Does</a> |
  <a href="#plugins">Plugins</a> |
  <a href="#switching">Switching</a> |
  <a href="#limitations">Limitations</a> |
  <a href="#development">Development</a>
</p>

---

Labstead is one site to see and control a homelab. It finds the machines and apps on Docker, Kubernetes and Proxmox VE by itself, shows their state and logs, changes their settings, and keeps them up to date.

![The first page](.github/media/home.webp)

![Plugins](.github/media/plugins.svg)

## Installation

It runs on 64-bit Intel, AMD and Arm processors. The image is about 60 MB to download. With the demo and 4 open browsers it used 104 MB of memory at most, measured with `pnpm smoke`.

There is no release yet, so build the image first:

```bash
git clone https://github.com/SilkePilon/labstead.git
cd labstead
docker build -f deploy/Dockerfile -t ghcr.io/silkepilon/labstead:latest .
```

### Docker Compose

1. Put [compose.yaml](deploy/compose.yaml) in an empty folder.
2. Run `docker compose up -d` there.
3. Open `http://<address of the machine>:7456`.

Access to the Docker socket equals root on the machine. See [Security](docs/guide/security.md) for what that means and how to give less.

### Kubernetes

Push the image to a registry that the cluster can reach, then install the chart from the folder:

```bash
helm install labstead deploy/helm/labstead \
  --namespace labstead --create-namespace \
  --set image.repository=registry.home.example/labstead --set image.tag=latest
```

### Proxmox

Run it in a small virtual machine with Docker, then connect Proxmox VE with a token. The [Proxmox VE plugin](plugins/proxmox/README.md#connect) has the command that makes one.

[Install](docs/guide/install.md) has the steps for Podman, Synology, Unraid, Argo CD and Flux, and [Behind a proxy](docs/guide/proxy.md) the ones for Traefik, Caddy, Nginx Proxy Manager and Cloudflare Tunnel.

## First Start

The first visit makes the owner account. After that, the setup shows what was found, asks for the keys of apps that need one, and makes the pages. It only reads until a step is confirmed, and every step after the account can be skipped.

![The setup](.github/media/setup.webp)

When the site asks for a setup code, it is in the log: `docker compose logs labstead`.

To look around first, start the demo. It shows a made-up home and needs no access to anything:

```bash
docker run --rm -p 7456:7456 -e LABSTEAD_DEMO=1 ghcr.io/silkepilon/labstead:latest
```

## What It Does

### Pages and widgets

Pages are made from what is connected, and can be changed by dragging. A widget is a function and not a product: **Ad blocking** works with every connected service that blocks ads. See [Pages and widgets](docs/guide/pages.md).

On a phone, the site can be added to the home screen.

<p align="center">
  <img src=".github/media/phone.webp" alt="The site on a phone" width="300">
</p>

### Apps

Every app has its state, numbers, logs, changes and settings in one window. Settings such as memory and variables are written to the Compose file or the manifest. The difference is shown first, and comments stay.

![The logs of an app](.github/media/logs.webp)

Apps that Argo CD or Flux manages are changed with a commit or a pull request, on GitHub, GitLab, Forgejo, Gitea, Bitbucket or Azure DevOps. See [GitOps](docs/guide/gitops.md).

### Updates

Images, charts, system packages, K3s, Kubernetes and Proxmox VE. Each update is checked first, and the result is watched for 30 minutes. When something is wrong, the previous version comes back.

![Updates](.github/media/updates.webp)

Nothing is installed by itself until the rules say so. Breaking changes and changes to a database always wait for a review. See [Updates](docs/guide/updates.md).

### Alerts

**Needs attention** lists what is wrong and what soon will be, such as a volume that is nearly full or a certificate that expires. New ones are sent to the browser, or to ntfy, Telegram, Discord, Slack, Signal, Matrix, email and six other channels. See [Alerts](docs/guide/alerts.md).

![Needs attention](.github/media/alerts.webp)

### Users and access

Passkeys, passwords, or a sign-in provider with OpenID Connect. Each account has a level, and can be limited to some apps. See [Access](docs/guide/access.md).

![Users and access](.github/media/access.webp)

### Assistant

Optional, with an own API key or a local model such as Ollama. It answers questions, makes widgets and prepares changes, and waits for approval. When it is off, no part of it is visible. See [Assistant and agents](docs/guide/assistant.md).

![A change that waits for approval](.github/media/assistant.webp)

The answer in this picture is an example. Coding agents can use the same tools through MCP.

## Plugins

Everything in the map above is a plugin, and ours have no extra rights. Each one runs in a sealed box and only reaches the addresses of its own connection.

A small plugin is one YAML file:

```yaml
id: my-alerts
name: My alerts
what: Open alerts
about: Shows the open alerts of Alertmanager.
group: Metrics
logo: prometheus

connect:
  fields:
    address: { type: address, label: Address, example: "http://192.0.2.10:9093" }
  test:
    get: /api/v2/status
    version: .versionInfo.version

collect:
  alerts:
    every: 15s
    get: /api/v2/alerts
    items:
      issue:
        from: .
        where: .status.state != suppressed
        id: .fingerprint
        name: .labels.alertname
        level: .labels.severity | map critical=bad else=look
        why: .annotations.summary
        since: .startsAt
```

The alerts then show in **Needs attention**. Larger plugins are written in TypeScript. [Write a first plugin](docs/plugins/first-plugin.md) explains both.

## Switching

The setup finds these tools and takes over what it can, after showing a list. The old tool keeps running.

| From | Comes over |
| --- | --- |
| Homepage | Apps, links, keys, pages |
| Homarr | Apps, keys, checks, boards |
| Dashy, Glance | Apps, links, checks, pages |
| Heimdall | Apps, links, keys |
| Uptime Kuma | Checks |
| Portainer | Docker hosts and update rules. Stacks are found without an import |
| Dockge | Nothing is needed, stacks are found |
| Watchtower, What's Up Docker, Diun | Update rules per app |

[Switching](docs/guide/switching.md) lists what stays behind.

## Limitations

- It is new, and nobody outside the project has reviewed its security yet. Keep it inside the home network.
- There is no release yet. The first ones can change settings without a migration.
- Not every plugin was tested with the real service. The page of each plugin says how it was tested.
- There is no public status page.
- There are no backups. Going back to an older version does not bring back old data.
- It is not a reverse proxy. Use the one that is already there.
- Windows machines are not supported. macOS is not tested.
- The paid AI services were not tested with a real key yet.

## Development

Requires [Node.js 26](https://nodejs.org/) (the version in `.nvmrc`) and [pnpm 12](https://pnpm.io/).

```bash
git clone https://github.com/SilkePilon/labstead.git
cd labstead
pnpm install
pnpm dev --demo
```

- `pnpm lint`, `pnpm typecheck` and `pnpm test` have to pass for every pull request.
- `pnpm build` makes the `dist` folder, and `pnpm smoke` starts it and measures its memory.
- `node scripts/readme-map.ts` draws the map of plugins again, and `node scripts/shots.ts` takes the pictures from the demo.

See [Contributing](CONTRIBUTING.md) and the [documentation](docs/README.md).

## License

[MIT](LICENSE)

<p align="center">
  <a href="https://github.com/SilkePilon/labstead">GitHub</a> |
  <a href="https://github.com/SilkePilon/labstead/issues">Issues</a> |
  <a href="docs/README.md">Documentation</a>
</p>
