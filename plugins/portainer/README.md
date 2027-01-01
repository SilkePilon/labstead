# Portainer

The Docker hosts that [Portainer](https://docs.portainer.io) manages, with their apps and containers.

When the site can reach Docker itself, connect that instead: the plugin Docker shows more and edits Compose files. Portainer is useful for hosts that only Portainer can reach. A host that the plugin Docker shows already is left out here, so nothing is there twice.

## Connect

Create an access token under My account. A token has all rights of its user, and Portainer has no smaller one. An administrator sees everything. Another user only sees containers that were shared with them, which is nothing at the start.

Settings of an old Portainer can be imported in the setup of the site. That is separate from this plugin.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Platform, machine, app and part of every host | 30 seconds | 2, and 1 per host |
| Processor and memory of containers | 1 minute | 1 per running container |
| Logs | When they are opened | 1 per container |

- Containers are grouped into apps in the same way as in the plugin Docker.
- A host that Portainer cannot reach is offline.
- Kubernetes, Podman and Azure environments are left out.

## Actions

Start, stop and restart an app or a container, and update a stack. An update downloads the images of the stack again and starts it with them, from the file in Portainer or from its git repository. When an image cannot be downloaded, the old containers keep running.

Portainer itself cannot be stopped here, because nothing could start it again.

## Tested with

Portainer CE 2.45.6 with Docker 29.10.2 in containers, on 2027-01-01: reading, every action, logs, a stack whose images could not be downloaded, a token of a normal user and a wrong token. A stack from git is only tested with made-up answers, and so is a host that is down.

Source: [API](https://docs.portainer.io/api/docs).
