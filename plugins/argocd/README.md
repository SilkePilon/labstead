# Argo CD

Shows what Argo CD keeps the same as git, and links every app to its files.

## What it shows

- Every application with its sync state, health, repository, path, branch, commit and last sync.
- What differs from git, or why a sync failed, in a few words.
- On each app of the cluster: the application that manages it and the file in git that defines it. Changes to such an app go through git.

## What it can do

- Sync, and check git for changes now. Both wait for the result.
- Roll back to an earlier commit. Automatic sync is paused, so Argo CD does not undo the rollback.
- Pause and resume automatic sync.

## Connect

Turn on the Kubernetes plugin. This plugin uses its connection and reads the `Application` objects of the cluster, so no login for Argo CD is needed.

| Rights on `applications.argoproj.io` | For |
|---|---|
| `get`, `list`, `watch` | Showing |
| `patch` | Syncing, rolling back, pausing |

An application that another application manages can get its automatic sync back at the next sync of that parent. The message says so.
