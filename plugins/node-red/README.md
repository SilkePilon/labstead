# Node-RED

Shows the flows of [Node-RED](https://nodered.org) and which of them have a node that lost its connection, for example to a broker or a device. It also says when all flows are stopped because nodes are missing.

Node-RED does not remember runs, so there is no last run.

## Connect

Enter the address of the editor, usually port 1880. A user and password are only needed when `adminAuth` is set in `settings.js`. Signing in through another website, such as GitHub, is not supported.

A user with the permission `read` sees everything. Turning flows on and off needs the permission `*`.

## When a flow has a problem

Nodes show their state below themselves in the editor. A flow has a problem when one of its nodes is red and its text is about a lost connection or an error, or when a node keeps trying to connect for 30 seconds. Red alone is not enough, because many nodes use it for "off".

## What it may do

Turn a flow on and off. Node-RED then restarts this flow.

## Tested with

| Version | How |
|---|---|
| 5.0.12 | The real program in a container with a login and a broker that does not answer, 2027-01-01 |

## Missing

- New versions of nodes.
- Messages of the debug window, because they can hold private data.

## Sources

- [Admin API](https://nodered.org/docs/api/admin/methods/)
- [Source code](https://github.com/node-red/node-red) of `editor-api/lib/editor/comms.js` and `editor-api/lib/auth`
