# Installing Labstead

| You run | Use |
|---|---|
| Docker | [compose.yaml](compose.yaml) |
| Kubernetes or k3s | [Helm chart](#kubernetes) |
| Something else with containers | [Variants](#variants) |

The image is for 64-bit Intel, AMD and Arm processors. A Raspberry Pi 5 with about 300 MB of free memory is enough.

## Docker

Put [compose.yaml](compose.yaml) in an empty folder and start it there:

```sh
docker compose up -d
docker compose logs labstead
```

Open `http://<address of the machine>:7456`. When the site asks for a code, it is in the log. No variable is required, and the key that protects saved passwords is made at the first start.

Everything Labstead keeps is in the `data` folder next to the file.

### Why the file looks like this

**The Docker socket.** Labstead reads containers, logs and numbers through it, and restarts and updates apps. Access to the socket equals root on the machine. Writing `:ro` behind the mount does not change that. Use the [socket proxy](#only-reading) if Labstead may only look.

**A published port, not the network of the machine.** A published port opens with Docker Desktop, with a firewall, and when something else uses port 7456 (change the left number). The network of the machine shows more, but then the site does not open when a firewall such as ufw or firewalld blocks the port. See [Network of the machine](#network-of-the-machine).

**No folders of the machine, no `privileged`.** Temperatures, disks and system updates need more than the socket file gives. Labstead can start a helper container through the socket for that, and asks before it does.

**A normal user.** The container starts as root for a moment, reads which group owns the socket, gives the data folder to user 1000 and continues as that user with that group. It has no Linux capabilities left after that. Set `PUID` and `PGID` to use another user.

**A read-only file system.** Only `/data` and `/tmp` can be written.

### Settings

| Variable | Default | What it does |
|---|---|---|
| `LABSTEAD_PORT` | `7456` | Port inside the container |
| `LABSTEAD_URL` | | Address people open, when a proxy does not pass it on |
| `LABSTEAD_PROXIES` | private addresses | Proxies whose headers are trusted, as ranges. `none` trusts nobody |
| `LABSTEAD_SECRET` | | Protects saved passwords instead of the key file in `/data`. At least 16 characters |
| `LABSTEAD_SECRET_FILE` | | The same, read from a file |
| `LABSTEAD_LOG` | `info` | `debug`, `info`, `warn` or `error` |
| `LABSTEAD_OFFLINE` | `off` | Never connects to the internet |
| `LABSTEAD_DEMO` | `off` | Shows a made-up home |
| `DOCKER_HOST` | the socket | Another address of Docker, such as `tcp://docker:2375` |
| `PUID`, `PGID` | `1000` | User and group that own `/data` |

### Locked out

```sh
docker compose exec labstead labstead reset-login
```

This prints an address that works once and asks for a new passkey or password.

## Variants

Each file is complete. Use it instead of `compose.yaml`.

### Network of the machine

[compose/host-network.yaml](compose/host-network.yaml), for Linux servers.

| | Published port | Network of the machine |
|---|---|---|
| Finds devices that announce themselves, such as a NAS, TV or printer | No | Yes |
| Reaches apps that publish no port | Only when they share a network | Yes |
| Wakes machines over the network | No | Yes |
| Opens with a firewall on the machine | Yes | After opening port 7456 |
| Docker Desktop | Yes | Only with host networking on in its settings |
| Port 7456 is taken | Change the left number | Change `LABSTEAD_PORT` |

Open the port when needed: `sudo ufw allow 7456/tcp`, or `sudo firewall-cmd --add-port=7456/tcp --permanent && sudo firewall-cmd --reload`.

### Only reading

[compose/socket-proxy.yaml](compose/socket-proxy.yaml) puts [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy) in between. Labstead sees containers, logs, images and volumes, and cannot change anything. Restarting, updating, terminals and the helper do not work.

Environment variables of containers stay visible, also passwords in them.

### Podman

[compose/podman.yaml](compose/podman.yaml). Start the socket first:

```sh
sudo systemctl enable --now podman.socket
```

For Podman without root, run `systemctl --user enable --now podman.socket` and mount `${XDG_RUNTIME_DIR}/podman/podman.sock` instead. `label=disable` is needed because SELinux keeps containers away from the socket.

### Docker without root

[compose/rootless-docker.yaml](compose/rootless-docker.yaml). Start it as the user that runs Docker. Labstead can do what that user can do, so temperatures and system updates are not available.

### Synology

Use Container Manager, **Project**, **Create**, and paste `compose.yaml`. Replace `./data` with a folder that exists, for example `/volume1/docker/labstead`.

### Unraid

Copy [unraid/labstead.xml](unraid/labstead.xml) to `/boot/config/plugins/dockerMan/templates-user/` and choose it under **Docker**, **Add Container**, **Template**. Data goes to `/mnt/user/appdata/labstead`.

## Behind a proxy

Labstead needs its own name, such as `labstead.home.example`. A path such as `/labstead` does not work. Passkeys and notifications in the browser need HTTPS.

### Traefik

[compose/traefik.yaml](compose/traefik.yaml). Change the name, and `proxy` when your network has another name.

### Caddy

Use [compose/proxy.yaml](compose/proxy.yaml) with the network Caddy is in, then add:

```
labstead.home.example {
  reverse_proxy labstead:7456
}
```

### Nginx Proxy Manager

Use [compose/proxy.yaml](compose/proxy.yaml), then add a proxy host with scheme `http`, name `labstead`, port `7456`, and **Websockets Support** on. Without it everything works except terminals.

### Nginx

```nginx
location / {
  proxy_pass http://labstead:7456;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_buffering off;
  proxy_read_timeout 1h;
}
```

## Kubernetes

```sh
helm install labstead oci://ghcr.io/silkepilon/charts/labstead --namespace labstead --create-namespace
```

The notes after the install say how to open the site and where the code is. All values are in [values.yaml](helm/labstead/values.yaml). Without Helm, use [kubernetes/labstead.yaml](kubernetes/labstead.yaml). For GitOps there are examples for [Argo CD](gitops/argocd.yaml) and [Flux](gitops/flux.yaml).

### Rights

Reading the cluster is always on, without secrets. The rest is a value:

| Value | Default | Allows |
|---|---|---|
| `permissions.usage` | on | Disk, network and volume use of the nodes. Uses `nodes/proxy`, which can also run commands in containers |
| `permissions.control` | on | Restart, scale, change and update apps that already run |
| `permissions.terminal` | off | Terminals in containers, also in those without a shell |
| `permissions.storage` | off | Deleting unused volumes, with their data |
| `permissions.secrets` | off | Reading and changing secrets. Finds Helm releases and keys of apps |
| `permissions.nodes` | off | Draining, restarting and shutting down nodes, and moving a database to a new version. Creates pods |
| `permissions.forward` | off | Opening connections to apps through the Kubernetes API. Only for a [site outside of the cluster](../docs/guide/install.md#outside-of-the-cluster) that uses this service account |
| `permissions.install` | off | Everything in the cluster, for installing apps and updating charts |
| `helper.enabled` | off | A privileged container on every node, for temperatures, disks and system updates |

Somebody who can change an app can run any image with the rights of that app. Somebody who can use the helper is root on every node.

The helper needs a namespace that allows privileged pods. When the cluster enforces a stricter level:

```sh
kubectl label namespace labstead pod-security.kubernetes.io/enforce=privileged
```

### Open it

```yaml
ingress:
  enabled: true
  className: traefik
  host: labstead.home.example
```

Or with the Gateway API:

```yaml
gateway:
  enabled: true
  host: labstead.home.example
  parentRefs:
    - name: gateway
      namespace: default
```

There is always one pod, because the data is a SQLite file. An update stops the old pod before the new one starts, so the site is away for a few seconds. The volume stays when the release is removed. Set `persistence.keep` to `false` to remove it too.

## The image

Alpine with Node and nothing to build with. Alpine is used because the official Node image on it is 63 MB to download for Intel and AMD, against 87 MB for the slim Debian one, and it already has the shell and `nsenter` that the helper needs.

Build it yourself from the root of the repository:

```sh
docker build -f deploy/Dockerfile -t labstead .
```

Steps run on the processor of the computer that builds, so an image for the other processor needs no emulation. The base images are the official ones from Amazon's public registry, because Docker Hub limits how often an address may download. `--build-arg IMAGES=docker.io/library` takes them from Docker Hub.

| Command in the image | What it does |
|---|---|
| `labstead start` | Starts the server, the default |
| `labstead reset-login` | Makes a [login code](#locked-out) for the owner |
| `labstead health` | Ends with 0 when the server answers |
| `labstead <program>` | Runs that program, for example `labstead sh` |
