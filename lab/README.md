# Lab

A mock homelab for developing and testing. Everything runs on one PC, in containers and small virtual machines, and can be removed again completely.

## Needs

- Linux with Docker and about 60 GB of free disk space
- `/dev/kvm` for every part except `docker`
- Node 26, `kubectl` and `helm` for `k3s`, and also `kind` for `k8s`

## Use

```sh
lab/lab up docker
lab/lab status docker
lab/lab check docker
lab/lab down docker
```

| Command | What it does |
|---|---|
| `up` | Starts a part. The first time it downloads and sets up everything. Running it twice is fine |
| `down` | Stops a part and keeps its data |
| `status` | Shows what runs and how much memory it uses |
| `check` | Tests through the APIs that the part is in the state it should be in |
| `reset` | Puts a part back to the start and keeps downloads |
| `purge` | Removes a part completely. `purge all` also removes shared machines and the image cache |

| Part | What it is |
|---|---|
| `docker` | A home server with about 28 apps, started with Docker Compose |
| `k3s` | A k3s cluster with 3 nodes, Argo CD and a git server |
| `k8s` | A kubeadm cluster with 3 nodes and Flux, made with kind |
| `proxmox` | A real Proxmox VE with two containers and two virtual machines |
| `os` | Eleven Linux distributions that have updates waiting |

Some parts take names after `--with`:

```sh
lab/lab up docker --with documents,files,caddy,npm,zigbee
lab/lab down docker --with files
lab/lab up os --with debian-13,arch
```

## Addresses and keys

All addresses, user names, passwords and keys are in `~/.cache/labstead/lab.json`. They are made on the first start and are only valid in this lab. Never commit them.

Ports are only open on `127.0.0.1`. An app in the `docker` part has its normal port plus 20000, so Jellyfin is on `http://127.0.0.1:28096`. Containers in the Docker network `labstead-lab` can use the normal port on `10.77.0.10`.

## Docker Hub

Docker Hub limits how much one address may download. The lab therefore takes images from the registries of the makers where it can, and never asks Docker Hub by itself. A few images are only on Docker Hub. On a new PC, fetch them once:

```sh
LAB_DOCKER_HUB=on lab/lab up docker
```

They stay in a cache (`labstead-mirror`), and after that everything works without Docker Hub. The `k8s` part needs the same once, for the kind node image. The `npm` group too.

## Broken on purpose

Several things are broken so that they can be shown and repaired: a container that keeps restarting, one that is unhealthy, one near its memory limit, old images, an app that is out of sync, a failing job and more. `lab check` lists them.

## Change something

- Apps of the home server: `docker/stacks` and `docker/appdata`
- First setup of each app: `src/docker/apps`
- Apps on the clusters: `k3s/repo` and `k8s/repo`
- Distributions: `os` and `src/os/machines.ts`

Run `lab reset <part>` and `lab up <part>` after a change.
