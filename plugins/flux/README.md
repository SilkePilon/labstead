# Flux

Shows what Flux keeps the same as git, and links every app to its files.

## What it shows

- Every Kustomization and HelmRelease with its state, source, path, branch, commit and last sync.
- Why something does not work, such as *Path not found in the repository* or *Waits for infrastructure*.
- On each app of the cluster: what manages it and the file in git that defines it. Changes to such an app go through git.

## What it can do

- Sync, including a fresh look at the source. It waits for the result.
- Check the source for changes.
- Pause and resume.

Flux has no rollback of its own. Undo the change in git instead.

## Connect

Turn on the Kubernetes plugin. This plugin uses its connection.

| Rights | For |
|---|---|
| `get`, `list`, `watch` on `kustomize.toolkit.fluxcd.io`, `helm.toolkit.fluxcd.io`, `source.toolkit.fluxcd.io` | Showing |
| `patch` on the same | Syncing, pausing |

When another Kustomization manages the paused object, it can resume it at its next sync, unless git says `suspend: true` too.
