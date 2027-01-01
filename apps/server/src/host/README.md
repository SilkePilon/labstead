# host

Everything that stands behind `lab`. A call of a plugin comes in with its box and a context, and leaves over HTTP, Docker, Kubernetes, SSH, MQTT, SNMP, TCP or UDP.

```ts
const trust = createTrust(db);
const host = createHost({ trust });
const boxes = createBoxes({ onHostCall: (call) => host.call(call, contextOf(call)) });
host.closeBox(box.id);
host.closeLink(connection.id);
```

`closeBox` ends everything a box has open. Call it when a box stops or dies. `closeLink` ends the shared connections of one link. Changed fields do that by themselves at the next call.

In the box, `prepare(plugin)` from `@labstead/sdk/runtime` turns `lab.*` into these calls. Every function of a plugin gets `{ connection, config, settings }` as first argument instead of `lab`. `terminal.open` gets a stream as third argument (text, bytes or `{ cols, rows }`) and gives a stream of bytes.

## Context

| Field | What |
|---|---|
| `link` | The connection whose address is used. With `needs` it is the one of the other plugin |
| `link.id` | Certificates, cookies, sessions and open connections belong to this |
| `link.address` | The address as typed |
| `link.fields` | All fields with secrets. Fill `{field}` in `headers`, `query` and `basic`. One with an empty field is left out |
| `link.openSession` | Runs `connect.session`. Give that call `opening: true`, otherwise it waits for itself |
| `link.anyCertificate` | Switches the check of certificates off |
| `fields`, `secrets` | The fields of this plugin and the names of the secret ones, for `lab.secret()` and `{field}` in `reach` |
| `reach` | The list from the manifest |
| `callbacks` | What other parts of the server do |

## Names of fields

| Way | Fields |
|---|---|
| `docker` | address: empty, a path, `unix://`, `tcp://`, `https://`, `ssh://user@host/path`. `ca`, `cert`, `key` for TLS. `sshKey`, `sshPassword`, `sshPassphrase`, `sshJump` |
| `kubernetes` | `kubeconfig` and `context`, or an address with `token` and `ca`, or nothing inside a cluster |
| `ssh` | address `user@host:port`, `user`, `password`, `key`, `passphrase`, `rootPassword`, `jump` |
| any, for `lab.ssh` next to it | `sshAddress`, `sshUser`, `sshKey`, `sshPassword`, `sshPassphrase`, `sshRootPassword`, `sshJump` |
| `mqtt` | address, `user`, `password`, `ca`, `version` (`3.1.1` or `5`) |
| `snmp` | address, `version` (`1`, `2c`, `3`), `community`, `user`, `authPassword`, `authProtocol`, `privacyPassword`, `privacyProtocol` |

## Addresses

A path goes to the address of the connection. A full address must have the same host and port, or be in `reach`:

| Entry | Allows |
|---|---|
| `api.example.com` | Ports 80 and 443 |
| `api.example.com:8443` | Only that port |
| `*.example.com` | Every name below it |
| `{field}`, `{field}:9000` | What the user typed in that field |
| `local`, `local:9` | Every address inside the home network, also broadcast |
| `*` | Every public name |

What the user typed may lead anywhere, because most services at home have a private address. A public name written by the author of a plugin may not lead to a private address: the answer of the name server is checked, and the connection goes to the checked address. Redirects follow the same rules. Keys only travel along on the same origin, or from HTTP to HTTPS on the same host.

## Through a cluster or Docker

`createHost` gets `ways(app)`: the connected clusters and Docker hosts, and which of them has the app (`home`). `through/` opens a connection with them when an address does not work from here.

| Address | Way |
|---|---|
| `service.namespace.svc`, `.svc.cluster.local` | Port-forward to a ready pod. Then the name server |
| `service.namespace`, `.svc.<other domain>` | The name server first, unless the app is known in a cluster |
| The address of a service or pod | Port-forward, when it is in a range of a connected cluster |
| The name of a container | SSH to its Docker host |

- Only for an address that a person typed: the address of the connection or a `{field}` in `reach`. Not for a default, and not for other entries of `reach`.
- Only the ports of the service. For the address of a pod, only the ports that it names.
- A name that exists in two places is refused, unless the app says which one it is.
- One WebSocket with `v4.channel.k8s.io` per connection, at most 32 per pod. Connections are kept and used again by the same agent as all others. They end when the cluster is disconnected.
- A pod that goes away is replaced by another ready one. After a working connection it waits up to 20 seconds for that.
- This protocol cannot close only one direction. After the last byte is sent, the connection stays until 30 seconds pass without an answer.
- A site inside a cluster reaches its own cluster directly.

`onlyInside` in `net/inside.ts` has the sentences for an address that cannot be reached. `git://` goes directly.

## Repositories

`lab.repo` uses the program `git`. Each repository has a bare copy in the folder `repos` of the data folder, at most 500 commits deep at first, and no files are ever checked out. A copy that is not used for 30 days is removed.

- `git` never talks to the outside. It only reaches a relay on `127.0.0.1`, under an address that is made for one call and then closed. The relay passes on the few requests git needs, through the same HTTP and SSH as everything else here. So the rules for addresses, certificates and host keys are the same, and `git` never sees a key.
- It starts without the settings of the machine, hooks, prompts, credential helpers, submodules and other protocols.
- A commit is pushed with `--force-with-lease` for the commit it was made from, so it never replaces the work of somebody else.
- A repository of more than 1 GB is refused.

## Secrets

`lab.secret('key')` gives a marker. The value goes in when a request leaves, encoded for the place where it stands. In answers, errors and streams a value of 8 characters or more becomes the marker again. Shorter ones stay, because replacing `admin` everywhere would break answers. In a shell command the value is put in as one quoted word. What `lab.tcp` sends may have the marker inside a word of base64.

## Certificates

A certificate that no known authority signed is accepted once for an address inside the home network, and its fingerprint is remembered. Another one later is refused with `changed` and both fingerprints in `details`. To accept it, call `trust.forget(link, place)`. SSH host keys work the same. Outside the home network, or when the connection has its own `ca`, there is no first time.

## Limits

Per box: 16 requests at the same time and 256 waiting, 128 streams, 48 sockets, 200 MB per minute (more waits). Per link: 8 requests at the same time. An answer or file is at most 50 MB. A request takes at most 30 seconds, for a stream that counts until the headers. `GET`, `HEAD` and `OPTIONS` are tried 3 times when the connection breaks or the service answers 429, 502, 503 or 504.

## Errors

Errors are `HostError` with a `code`, or `HttpError` with `status` and `text`. `faults` in `@labstead/sdk` has short words for every code: `name`, `refused`, `connect`, `certificate`, `changed`, `login`, `denied`, `blocked`, `timeout`, `missing`, `large`, `limit`, `service`, `answer`, `input`, `stopped`.

## YAML

`lab.yaml.edit` changes the text itself, so everything else in the file stays as it is. After every step the result is parsed and compared. When it is not what was asked, the edit fails and nothing changes.

- A path has keys, numbers, the text of an entry, or a match such as `{ name: 'web' }` or `{ 'metadata.name': 'web' }`.
- In a file with several documents the first part chooses one, by number or match.
- A number after the last entry, or a match that fits nothing, adds an entry.
- A value that comes from an anchor is copied to the place where it changes.

## Tests

`pnpm exec vitest run test/host` runs without other machines. With `LABSTEAD_LAB=1` it also uses the mock homelab and starts small containers named `labstead-host-...`. `LABSTEAD_KUBECONFIG` chooses another throwaway cluster.
