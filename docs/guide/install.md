# Install

Labstead is one container. It keeps everything in one folder, `/data`.

- It runs on 64-bit Intel, AMD and Arm processors, such as a Raspberry Pi 5.
- Keep about 300 MB of memory free.
- It uses port 7456.

There is no release yet. Until there is one, build the image on the machine first:

```sh
git clone https://github.com/SilkePilon/labstead.git
cd labstead
docker build -f deploy/Dockerfile -t ghcr.io/silkepilon/labstead:latest .
```

The compose files then use that image, as long as nothing pulls a newer one.

## Docker

1. Make a folder and put [compose.yaml](../../deploy/compose.yaml) in it.
2. Start it:

   ```sh
   docker compose up -d
   ```

3. Open `http://<address of the machine>:7456`.
4. When the site asks for a setup code, read it in the log:

   ```sh
   docker compose logs labstead
   ```

The file mounts the Docker socket. That gives full control over the machine, see [Security](security.md). To only look, use the [socket proxy](../../deploy/compose/socket-proxy.yaml).

Two things need the [network of the machine](../../deploy/README.md#network-of-the-machine): finding devices that announce themselves, and waking machines.

To update Labstead, run `docker compose pull && docker compose up -d`. Before the first release, build the image again instead of `pull`.

## Podman

Start the socket of Podman, then use [podman.yaml](../../deploy/compose/podman.yaml) instead of `compose.yaml`:

```sh
sudo systemctl enable --now podman.socket
sudo podman compose -f podman.yaml up -d
```

For Podman without root, run `systemctl --user enable --now podman.socket` and mount `${XDG_RUNTIME_DIR}/podman/podman.sock` instead.

`podman compose` needs a compose program, such as `podman-compose`. The plugin was tested with Podman 6.

## Synology

1. Make the folder `/volume1/docker/labstead` in File Station. Container Manager does not make it by itself.
2. Open Container Manager, **Project**, **Create**, and choose that folder.
3. Paste [compose.yaml](../../deploy/compose.yaml) and start the project.

Not tested on a real Synology yet.

## Unraid

1. Copy [labstead.xml](../../deploy/unraid/labstead.xml) to `/boot/config/plugins/dockerMan/templates-user/`.
2. Open **Docker**, **Add Container**, and choose it under **Template**.

The data goes to `/mnt/user/appdata/labstead`. Unraid keeps its own settings of every container. When a container is changed in Labstead and later edited in Unraid, the settings of Unraid win.

Not tested on a real Unraid server yet.

## Kubernetes

From a release:

```sh
helm install labstead oci://ghcr.io/silkepilon/charts/labstead \
  --namespace labstead --create-namespace
```

There is no release yet. Until then, push the image to a registry that the cluster can reach, and install from the folder:

```sh
helm install labstead deploy/helm/labstead \
  --namespace labstead --create-namespace \
  --set image.repository=registry.home.example/labstead --set image.tag=latest
```

The notes after the install say how to open the site. It always asks for the setup code on Kubernetes:

```sh
kubectl logs -n labstead deploy/labstead
```

By default, Labstead reads the cluster and changes apps that already run. Terminals, secrets, nodes and installing apps are off. Each has its own value, see [Rights](../../deploy/README.md#rights).

Without Helm, use [labstead.yaml](../../deploy/kubernetes/labstead.yaml).

## Outside of the cluster

Labstead can also run on a NAS or another Docker host next to the cluster. Connect Kubernetes under **Plugins** with a [kubeconfig](../../plugins/kubernetes/README.md#connect).

Names such as `prometheus.monitoring.svc` only exist inside the cluster. Labstead reaches these apps through the Kubernetes API, the same way as `kubectl port-forward`. This works for web apps, WebSockets, MQTT, databases and other TCP services, with no change in the cluster. UDP does not go through it.

A kubeconfig of an administrator and the role `edit` may do this. A limited account needs one more right:

```sh
kubectl create clusterrole labstead-forward --verb=create,get --resource=pods/portforward
kubectl create clusterrolebinding labstead-forward --clusterrole=labstead-forward --serviceaccount=labstead:labstead
```

With this right the account can reach every port of every pod. Use `kubectl create rolebinding` with `--namespace` to give it for one namespace. In the Helm chart the value is `permissions.forward`.

Without the right, Labstead looks for an address that works from outside: a published port, a route, a load balancer or a tailnet name.

### Docker on another machine

Apps without a published port are reached over SSH, when Docker is connected with `ssh://` or the same machine is connected with the plugin SSH. The SSH server has to allow TCP forwarding. With only `tcp://`, publish the port of the app.

## Argo CD

Commit [argocd.yaml](../../deploy/gitops/argocd.yaml) after changing the host name and the version. It needs a release, because it reads the chart from the registry.

## Flux

Commit [flux.yaml](../../deploy/gitops/flux.yaml) after changing the host name and the version. It needs a release too.

## Proxmox

Run Labstead in a small virtual machine with Docker, and follow [Docker](#docker) there. 1 core, 1 GB of memory and 8 GB of disk are enough.

Then connect Proxmox VE itself in the setup, or later under **Plugins**:

1. Open **Shell** of a node in Proxmox VE.
2. Paste the command from the [Proxmox VE plugin](../../plugins/proxmox/README.md#connect). There is one that can only read, and one with control.
3. Copy the token that it prints into Labstead, with the address `https://<address of the node>:8006`.

One token works for the whole cluster. There is no script yet that makes a container on Proxmox with Labstead in it.

## Remove it

```sh
docker compose down
```

The `data` folder stays. On Kubernetes, `helm uninstall labstead -n labstead` keeps the volume, unless `persistence.keep` is `false`.

Names of containers that Labstead started as helpers begin with `labstead-`.
