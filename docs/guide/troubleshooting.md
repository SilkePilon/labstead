# Troubleshooting

The log is the first place to look:

```sh
docker compose logs labstead
kubectl logs -n labstead deploy/labstead
```

`LABSTEAD_LOG=debug` shows more.

## The start

| What is seen | Cause | Do |
|---|---|---|
| The site does not open | A firewall, with the network of the machine | Use a published port, or [open port 7456](../../deploy/README.md#network-of-the-machine) |
| `Port 7456 is already in use` | Another program | Change the left number under `ports`, or `LABSTEAD_PORT` with the network of the machine |
| The site asks for a setup code | The start was more than 30 minutes ago, or the visit does not come from home | The code is in the log |
| A warning that data is lost | `/data` is not on a volume or folder | Add `./data:/data` to `volumes` |
| Nobody can sign in | | [Getting back in](access.md#getting-back-in) |

## Docker and Podman

The step **Platform** of the setup shows the line that is missing.

| What is seen | Cause | Do |
|---|---|---|
| The Docker socket is not mounted | The line is missing | Add `/var/run/docker.sock:/var/run/docker.sock` to `volumes` |
| The user may not use the socket | `user:` is set in the compose file | Remove `user:`, and use `PUID` and `PGID` |
| SELinux keeps the container away | Fedora and RHEL, when Docker or Podman labels containers | Add `label=disable` under `security_opt`. Use `:Z` only for the data folder, never for the socket |
| User namespaces keep the container away | `userns-remap` in the settings of Docker | Add `userns_mode: host` |
| No socket with rootless Docker | It is in another place | Mount `$XDG_RUNTIME_DIR/docker.sock`, see [the file](../../deploy/compose/rootless-docker.yaml) |
| No socket with Podman | It is not on by default | `systemctl enable --now podman.socket` |
| Buttons are missing behind a socket proxy | The proxy does not allow it | The [table of the Docker plugin](../../plugins/docker/README.md#with-a-socket-proxy) |
| The numbers of the machine are wrong | Docker Desktop runs in a hidden virtual machine | Connect the computer itself with SSH |
| No memory of containers on a Raspberry Pi | The kernel does not count it | Add `cgroup_enable=memory` to `/boot/firmware/cmdline.txt` and restart |

## The proxy

| What is seen | Cause | Do |
|---|---|---|
| Values do not change | The proxy keeps answers back | `proxy_buffering off` in Nginx |
| A terminal does not open | The proxy does not pass WebSockets | Turn on **Websockets Support**, or add the two lines with `Upgrade` |
| **Allow address** | A new name | Confirm it once with an account that manages access |
| No passkeys or push messages | The site is on `http://` or on an IP address | [Behind a proxy](proxy.md) |
| Links in invites have the wrong name | The proxy does not pass the name on | Set `LABSTEAD_URL` |
| Too many attempts for everybody | Visitors seem to have the same address | Add the proxy to `LABSTEAD_PROXIES` |

## Apps and machines

| What is seen | Cause | Do |
|---|---|---|
| An app is not found | It has no container here, or runs on another machine | Add that machine, or a link with the plugin [Links](../../plugins/links/README.md) |
| This address only works inside the cluster | The site runs outside, and its account may not use port-forward | [Allow it](install.md#outside-of-the-cluster), install the site in the cluster, or use another address such as the route of the app |
| This name only works inside Docker on its own machine | The app has no published port | Publish the port, or [connect over SSH](install.md#docker-on-another-machine) |
| The name exists in two clusters | The address does not say which one | Connect it from the page of the app |
| No temperature or disk health | The plugin Machines has no root on that machine | See [What needs root](../../plugins/machines/README.md#what-needs-root) |
| A connection failed | The address or key changed | Open the plugin. It shows the answer of the service |

## Ask for help

Open [an issue](https://github.com/SilkePilon/labstead/issues) with the version, the steps, and the log without names, addresses and keys.
