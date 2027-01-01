# Switching

Labstead finds other dashboards, monitors and container managers, and takes over what it can. It shows a list before anything is written. The other tool keeps running and is not changed, so both can run next to each other until the old one is no longer needed.

Only other update services have to stop, see [Updates](updates.md#another-update-service).

## How

- In the setup, the step **Import** shows what was found.
- After the setup, open `/#home/import` behind the address of the site.
- A file works too, for a tool on another machine. The step shows which file it needs.

The files are read from the container of the other tool through Docker.

## What comes over

| From | Comes over | Does not |
|---|---|---|
| Homepage | Apps, links, keys, pages, Docker hosts | Widgets without a matching plugin |
| Homarr | Apps, keys, checks, boards | Notes, own styles. Keys need `SECRET_ENCRYPTION_KEY`, which is read from the container |
| Homarr before 1.0 | Apps, keys, checks | |
| Dashy, Glance | Apps, links, checks, pages | Accounts of Dashy, and widgets without a match |
| Heimdall | Apps, links, keys | |
| Uptime Kuma | Checks | Status pages, maintenance times, checks that should fail, and types that are not known here |
| Portainer | Docker hosts and update rules, from a backup without a password | Users, teams, passwords of registries |
| Dockge | Nothing is needed | Other servers, add them as connections |
| Beszel | Alert channels | Machines. They stay in Beszel |
| Watchtower, What's Up Docker, Diun | Rules per app | Commands around updates |

A key is tested before it is saved. A key for an app whose plugin is not included yet is left out, and the list says so. The [map of plugins](../../README.md) shows which are included.

Alert channels are only taken over when there is a plugin for them, see [Alerts](alerts.md#where-alerts-go).

## Homepage

Labels on containers, such as `homepage.name`, `homepage.icon` and `homepage.href`, are also read without an import. They can stay.

## Portainer and Dockge

Stacks are found by themselves, because their containers have the labels of Compose. Files stay where they are. Stacks of Portainer live in its own volume: move them to a folder before removing Portainer, otherwise the files are lost.

To keep updates from git that Portainer does, leave them on there and set the apps to manual here. Otherwise turn them off first.

## Uptime Kuma

Every app with an address gets a check without an import. An import adds the checks of other addresses. The history stays in Uptime Kuma.

There is no public status page yet. Keep Uptime Kuma for that.

## Watchtower

Its labels for single containers are read, such as `com.centurylinklabs.watchtower.enable`. **Switch** in the rules for updates stops its container.

The difference: Labstead changes the Compose file too, so the file and the container stay the same.
