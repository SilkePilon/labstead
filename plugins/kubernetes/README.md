# Kubernetes

Shows and controls everything that runs in a cluster, and updates the cluster itself. Works with K3s, RKE2, kubeadm, k0s, MicroK8s, Talos Linux, kind and k3d.

## What it shows

- Apps as people know them. Workloads of one Helm release, Argo CD app or Flux release are one app, with its database and cache. Parts of the system are marked as *System*, and what comes with the cluster is one app.
- Pods and sidecar containers, with the reason in simple words when something is wrong, such as *Image not found*, *Out of memory* or *Volume is on another machine*.
- Machines with their role, CPU, memory, disk, network and pressure warnings. They are joined with the same machines from other plugins.
- Volumes with their use, jobs with their last runs and next run, addresses with who can reach them, certificates of cert-manager and why one was not issued or renewed, events and unused volumes.

CPU and memory come from metrics-server when it is installed, and from the machines themselves for the rest. Changes show up within about a second, because the plugin watches the cluster instead of asking again and again.

Some numbers are left out on purpose:

- The use of a volume that is a plain folder, such as local-path of K3s. The cluster only knows the use of the whole disk.
- Whether a machine is physical is a guess until another plugin knows it.
- An address counts as *Public* for the ingress classes of Cloudflare and ngrok, Tailscale Funnel, tunnel hosts in a cloudflared ConfigMap, and public IP addresses. Ports that are forwarded in a router are not visible from here.

## What it can do

- Start, stop and restart apps, and remember how many copies an app had.
- Delete pods, run jobs now, switch jobs on and off.
- Pause scheduling on a machine, move its apps away and reboot it. Disruption budgets are respected and volumes are waited for.
- Show and follow logs, open terminals in apps and on machines, read and write files.
- Change memory, CPU, health check, copies, machines, volume size, variables, image, chart version and exposure.
- Install and remove apps.
- Start a pod beside a database for the move to a new major version. It runs on the same machine with the same volumes, and is removed after 12 hours at the latest.
- Update the cluster.

Stopping an app that Argo CD manages pauses Argo CD for that app until it is started again.

## Connect

Inside the cluster nothing has to be entered. The Helm chart of Labstead makes a service account.

From outside, paste a kubeconfig:

```sh
kubectl config view --raw --flatten --minify
```

On K3s the file is `/etc/rancher/k3s/k3s.yaml`. Replace `127.0.0.1` in it with the address of the server. Kubeconfig files that start another program to sign in do not work. Use a token of a service account instead.

Apps in the cluster are then reached through the Kubernetes API, see [Outside of the cluster](../../docs/guide/install.md#outside-of-the-cluster).

### Fewer rights

The plugin finds out what it may do. It hides the rest and says what is missing.

| Rights | Result |
|---|---|
| Role `view` | Apps, pods, volumes, jobs, addresses and logs. No machines, no changes |
| Plus `get`, `list` and `watch` on `nodes` | Machines |
| Plus `get` on `nodes/proxy` | Use of disks, volumes and network, and CPU and memory without metrics-server |
| Plus `create` and `get` on `pods/portforward` | Plugins reach apps by the name of their service, when the site runs outside of the cluster |
| Role `edit` in one namespace | Full control in that namespace. Enter its name under *Namespaces* when the account may not list them |

The Helm chart has switches for each step.

## Apps in git

An app that Argo CD or Flux manages is changed in git. The plugin finds the file that defines it: plain manifests, kustomize with images and patches, values files, and values inside an Argo CD Application or a HelmRelease. The plugin of the git service has to be connected.

Not found automatically: values that only exist inside a chart. The message then names what to add to the values by hand.

An app that was installed by hand with Helm keeps no address of its chart. Enter it once under *Chart repositories*, for example `podinfo=oci://ghcr.io/stefanprodan/charts`. Until then its workload is changed directly, and the next `helm upgrade` may put it back.

## Updates of the cluster

Before an update the plugin checks that all machines are online, the datastore is healthy, no removed API is in use, and the installed charts accept the new version. Updates go one minor version at a time, one machine at a time, servers first. Apps move away for a minor version. The update stops at the first machine or system part that does not come back.

| Cluster | How |
|---|---|
| K3s, RKE2 | The System Upgrade Controller when it is installed, else the same upgrade images. Without access to Docker Hub the program comes from GitHub or `get.rke2.io` |
| kubeadm | `kubeadm upgrade` on each machine, with packages from `pkgs.k8s.io` or files from `dl.k8s.io` |
| MicroK8s | `snap refresh` |
| k0s | A plan for its own updater, Autopilot |
| Talos Linux | Shows the command for `talosctl` |
| kind, k3d, managed clusters | Not updated from here |

There is no way back to an older version.

## Access to machines

Terminals, files and updates on a machine use the helper of the Helm chart. Without it, a small privileged pod named `labstead-node-...` starts on that machine and ends after 10 minutes without use. When the namespace does not allow such pods, the message says so.

## Develop

```sh
pnpm plugin try kubernetes --field kubeconfig=@path/to/kubeconfig --watch
```

Tests against a real throwaway cluster are in `test/live`. They only run when `LABSTEAD_TEST_CLUSTER` holds the path of a kubeconfig. Apply `test/cluster/apps.yaml` first. Never use a cluster that matters.
