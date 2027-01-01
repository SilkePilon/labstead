# Updates

Labstead looks for new versions of container images, Helm charts, system packages, K3s and Kubernetes, and Proxmox VE. It shows them with release notes and checks, and installs them when that is allowed.

![Updates](../../.github/media/updates.webp)

At the start everything is manual: new versions are listed and nothing is installed. Choose **Built-in updates** in the setup, or change the rules later in **Updates**, **Rules**.

## Rules

| Rule | Start | Meaning |
|---|---|---|
| Minor and patch releases | Manual | Installed by itself when set to automatic |
| Major releases | Manual | The same for large releases |
| Prioritize security fixes | | Security fixes do not wait for the minimum age |
| Minimum release age | None | Waits 1, 3 or 7 days after a release |
| Install window | Any time | Only installs in these hours |
| Parallel installs | | 1, 3 or no limit |
| Group related apps | | Apps from the same repository with the same version are updated together |
| On failure | Roll back | Or only send an alert |
| Commit method | Push to main | Only for apps in git. Or a pull request |

The preview next to the rules shows what they would have done in the last 30 days.

One app can have its own rule under **Versions**: automatic, manual or off, and a version that stays where it is.

The rules are also in [homelab.yaml](configuration.md#updates).

## What is never done without asking

These wait for somebody to review them, also when the rules are automatic:

- Breaking changes in the release notes.
- A major release without release notes.
- Changed permissions in the release notes.
- A change to a database, or an update that cannot be rolled back.

An update is blocked when it cannot work, for example because the image does not exist for the processor of the machine, or because another update has to go first. The update says why.

These are only shown, with the official steps, and never installed: a new release of Debian, Ubuntu, Fedora, Alpine or Proxmox VE. The [System updates](../../plugins/system/README.md) plugin lists what it can install on each system.

The checks read release notes. They can miss something that the notes do not say.

## What happens during an update

1. The file that holds the version is changed, such as `compose.yaml`. Only that line, comments stay.
2. The new version is downloaded and started.
3. For 30 minutes, the health, the response and the errors are compared with before.
4. When something is wrong, the previous version comes back, or an alert is sent.

Apps in git are changed by a commit or a pull request, see [GitOps](gitops.md).

## Going back

Open **Updates**, **History**, or the **Changes** tab of the app, and choose **Roll back**.

Going back changes the version and not the data. An update that changed a database cannot be undone this way. Labstead makes no backups, so keep using a backup program.

## Databases

These updates always wait for a review.

A new major version of Postgres cannot read the files of the old one. Labstead moves the data:

1. The app stops.
2. The data is copied from the old server into the new one, in a second folder on the same volume.
3. The content of every table is compared.
4. The app starts with the new version.

The old folder stays, so going back is possible. What was written after the move is then lost. It needs free space for a second copy.

It does not start when the data is not on a volume, with replication, with extra tablespaces, with TimescaleDB, or when the new image misses an extension. The message says which one.

MariaDB and MySQL change their own files at the first start. Every table is checked after that. There is no way back to the old version.

For MongoDB and Elasticsearch, follow the official steps.

## Another update service

Only one service should install updates. When another one is found, Labstead does not install until **Switch** is chosen. It then does this, and **Switch back** undoes it:

| Service | What the switch does |
|---|---|
| Renovate, Dependabot | Takes over the rules and turns it off in its file, with a commit |
| Watchtower | Takes over its schedule and stops the container |
| What's Up Docker, Keel, Argo CD Image Updater, Flux image automation, System Upgrade Controller | Stops it |
| Unattended Upgrades, DNF Automatic and other timers of the system | Turns off the timer |

A service that only sends messages, such as Diun, can stay.

While a repository or an app cannot be read for a moment, updates stay paused. After the first start nothing is offered until every connection has listed its apps, two minutes at most.

## Private registries

Private images on GitHub, GitLab and Forgejo are checked with the token of that plugin. Other registries with a login cannot be checked yet.

## Without internet

`LABSTEAD_OFFLINE=1` turns off every check.
