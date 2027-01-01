# Store

One file per app that can be installed. The file does not know where the app will run. The server turns it into an app plan, and the plugin of the platform turns that plan into a Compose project or Kubernetes objects.

## A small example

```yaml
name: Gotify
what: Push messages to phones and browsers
group: Notifications
link: https://gotify.net
docs: [https://gotify.net/docs/install]
memory: 64 MB
processors: [amd64, arm64, arm]
port: 8070
services:
  app:
    image: ghcr.io/gotify/server:3.2.0
    web: 80
    data: { data: /app/data }
    variables: { GOTIFY_DEFAULTUSER_PASS: "{secret.admin}", TZ: "{zone}" }
    health: { path: /health }
secrets:
  admin: { label: Password, length: 20, what: The name to sign in with is admin }
```

## The app

| Key | What |
|---|---|
| `name`, `what`, `group`, `link` | Shown in the list |
| `docs` | The official pages this file was written from |
| `logo` | Name in [dashboard-icons](https://github.com/homarr-labs/dashboard-icons), when it differs from the file name |
| `memory` | Least amount of memory for a normal home |
| `processors` | `amd64`, `arm64`, `arm` |
| `also` | Other images of the same app, to see that it runs already |
| `port` | First choice for the port of the web page. Without it, the port inside is used |
| `https` | The app itself answers over HTTPS |
| `address` | `secure: true` when the app only works over HTTPS |
| `offers`, `wants` | Links between apps. Sonarr wants a `download-client`, qBittorrent offers it. `must: true` gives a warning when nothing offers it |
| `connect` | Fields of a plugin that are known after the installation |
| `notes` | What a person must know, such as the first password |
| `latest` | The reason, when there is no exact version |

## A service

| Key | What |
|---|---|
| `image` | Registry, name and exact version. Use the registry of the makers, and Docker Hub only when there is no other |
| `use` | Takes everything from a part in `parts.yaml`, such as `postgres`. Own keys win |
| `web` | Port of the web page |
| `open` | Other ports that are opened. `fixed: true` when the number cannot change |
| `inner` | Ports for the other services of the app |
| `data` | Folders with data of the app, as a path or as `{ path, size }` |
| `folders` | Folders that are shared with other apps. Described under `folders` of the app |
| `devices` | Devices of the machine. Described under `devices` of the app |
| `socket` | Reads the Docker socket. Such an app is only offered on Docker |
| `variables` | Environment variables |
| `health` | `path` of a page or a `command` |
| `needs` | Services that start first |
| `owner` | User and group that own the data, when the image does not run as root |
| `capabilities`, `sharedMemory`, `network: host` | Only when the documentation asks for it |

Other services are reached by their name. The main service gets the name of the app.

## Words that are filled in

| Word | Value |
|---|---|
| `{secret.name}` | A new random value. Described under `secrets`. It is only shown when it has a `label` |
| `{ask.name}` | An answer of the person. Described under `ask` |
| `{address}`, `{host}`, `{port}` | Where the app will answer |
| `{zone}`, `{user}`, `{group}` | Time zone, user and group |

A variable that would be empty is left out.

## Add an app

1. Write the file from the official documentation.
2. Run `node apps/server/src/store/tools/images.ts` and `node apps/server/src/store/tools/logos.ts`. They ask the registries which processors an image exists for, and update `images.json` and `logos.json`. Images on Docker Hub need `--docker-hub`.
3. Run `pnpm exec vitest run apps/server/test/store`. The check needs no network.
4. Start it for real on a Docker engine that is only for tests:

```sh
STORE_ENGINE=tcp://127.0.0.1:2375 STORE_ADDRESS=127.0.0.1 STORE_APPS=gotify \
  pnpm exec vitest run apps/server/test/store/real.lab.test.ts
```

The test installs the app, waits until it is healthy, opens the page, restarts it, looks if the data is still there, and removes it.
