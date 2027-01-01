# Docker

Shows and controls everything that runs in Docker, Docker Swarm or Podman on one machine. Add one connection per machine.

## What it shows

- Apps as people know them. A Compose project with one main service is one app with its database, cache and VPN as parts. A project with several services is several apps. Plain containers, Swarm services, Podman pods, and containers made by Portainer, Dockge, Komodo, Unraid or CasaOS are grouped the same way.
- Names, logos, categories and links. They come from the image, and from labels of Homepage, Traefik, Caddy and Unraid when these are present.
- State, restarts, exit codes, out of memory, failed health checks, processor and memory of every container. A change shows within a second.
- Volumes, folders, ports, networks and devices.
- Unused images, build cache and volumes without a container. A volume with a name is listed by itself, with the project it belonged to and what it holds when that can be seen.
- Jobs from the labels of Ofelia, with a button to run them now.
- What happened: crashes, restarts, stops and downloaded images.

## What it can do

- Start, stop, restart and remove, in the order the containers need. Containers that use the network of another one restart with it.
- Logs of one container or a whole app, a terminal, and files in containers, also in stopped ones.
- Change the image, memory, processor, health check, restart policy, exposure and variables.
- Install an app as a new Compose project, and remove it with or without its data.
- Run commands on the machine and in containers for other parts of the site, such as system updates.
- Start a second container beside a running one, with the same volumes, variables, networks and limits. An update to a new major version of a database uses it to copy the data. It is never shown as an app, and is gone after 12 hours at the latest.
- Download images from a private registry with the login that `docker login` saved on the machine.

## How changes work

Compose files stay the source of truth. Only the lines that change are written, comments and layout stay, and the result is shown before it is saved. Then Compose runs for that service. When the new version does not start, the old files and the old image come back.

Files are found through the labels of Compose and read on the machine itself, so a stacks folder does not have to be mounted. This also works for projects of Portainer, whose files are in its own volume. Variables from `.env` and `env_file` are changed in the file that holds them.

A container without a Compose file is made again with the same settings, networks, addresses, volumes and limits. The old one is kept until the new one runs. Memory, processor and restart policy change without a restart.

The image that was used before is kept as `labstead/previous`.

## Connect

On the same machine, mount the socket in the container of the site:

```yaml
volumes:
  - /var/run/docker.sock:/var/run/docker.sock
```

Access to the socket equals root on the machine. Mounting it with `:ro` changes nothing about that.

Other machines:

| Address | Use |
|---|---|
| `ssh://alex@nas.home.example` | SSH with a key or password. The user needs access to Docker |
| `tcp://nas.home.example:2376` | TLS with a CA, a client certificate and its key |
| `tcp://docker-proxy:2375` | A socket proxy, or a port without TLS in a trusted network |
| `/run/user/1000/podman/podman.sock` | Podman or rootless Docker |

### With a socket proxy

The plugin finds out what the proxy allows and hides the rest. For [docker-socket-proxy](https://github.com/Tecnativa/docker-socket-proxy):

| Setting | Gives |
|---|---|
| `CONTAINERS=1`, `INFO=1` | Apps, containers, processor and memory. This is the minimum |
| `IMAGES=1`, `VOLUMES=1`, `NETWORKS=1`, `SYSTEM=1` | Volumes, unused data and networks |
| `POST=1`, `ALLOW_START=1`, `ALLOW_STOP=1`, `ALLOW_RESTARTS=1` | Start, stop and restart |
| `EXEC=1` | Terminal |
| `POST=1`, `CONTAINERS=1`, `IMAGES=1` | Changes, updates and new apps. This equals full access |

## Helper containers

Some work needs a small container on the machine: reading a file, running Compose, running a command. They are called `labstead-…`, carry the label `labstead.helper`, and are removed when they are done. Two images are used, both from the public registry of Amazon, so Docker Hub limits do not matter: `busybox` (2 MB) for the details of the machine and commands, and `docker:29-cli` (55 MB) the first time a Compose file is changed.

## Limits

- Docker Desktop runs in a hidden virtual machine. Its numbers belong to that machine, and commands cannot reach the computer itself. The same counts for rootless Docker.
- On Raspberry Pi OS the kernel does not count memory per container until `cgroup_enable=memory` is added to `/boot/firmware/cmdline.txt`.
- Containers of Swarm and of systemd units (Quadlet) can be seen and restarted, but not changed.
- Podman does not tell which second network address was fixed by hand, so such an address can change when a container is made again.
- Images that are built on the machine are not updated.
- Updates of Docker itself come with the system updates.
- Containers made by Unraid can be changed. Its own template does not know about that, so editing the same container in Unraid puts the old values back.
