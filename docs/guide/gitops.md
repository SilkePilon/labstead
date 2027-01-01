# GitOps

When an app is defined in git, a change on the machine or in the cluster is undone at the next sync. Labstead sees that and changes the file in git instead.

## What is needed

1. The plugin of the platform: [Kubernetes](../../plugins/kubernetes/README.md) with [Argo CD](../../plugins/argocd/README.md) or [Flux](../../plugins/flux/README.md), or [Docker](../../plugins/docker/README.md) with Compose files in a repository.
2. The plugin of the git service, with a key that may write, see [Git services](#git-services).

Argo CD and Flux need no login of their own. They use the connection of the Kubernetes plugin.

## Git services

The site reads the addresses of the repositories from the apps and offers the right plugin, also for an own server. It asks an unknown host once which service it is. Several services at the same time are fine.

| Service | Plugin | Pull requests | Builds |
|---|---|---|---|
| GitHub, GitHub Enterprise | [GitHub](../../plugins/github/README.md) | Yes | Yes |
| GitLab, also an own server | [GitLab](../../plugins/gitlab/README.md) | Yes, as merge requests | Yes |
| Forgejo, Gitea, Codeberg | [Forgejo](../../plugins/forgejo/README.md) | Yes | Yes |
| Bitbucket | [Bitbucket](../../plugins/bitbucket/README.md) | Yes | Yes |
| Bitbucket Data Center | [Bitbucket Data Center](../../plugins/bitbucket-server/README.md) | Yes | Only their result |
| Azure DevOps, also an own server | [Azure DevOps](../../plugins/azure-devops/README.md) | Yes | Yes |
| Gogs, GitBucket, OneDev, Soft Serve, a bare repository over SSH | [Git](../../plugins/git/README.md) | No | No |
| cgit | [Git](../../plugins/git/README.md) | No, it only reads | No |

Chart repositories are not git services and need no login.

## Commit or pull request

Choose it in the settings under **General**, **Save changes**:

| Value | What happens |
|---|---|
| Directly | Files on the machine are written. Apps in git still get a commit |
| Commit | One commit on the branch that is deployed |
| Pull request | A branch that starts with `labstead/`, and a pull request. Merge it in the site or in git |

A service without pull requests always gets a commit. Automatic changes that should wait for a review are refused there.

Every change is shown as a difference first. Only the lines that change are written, and comments stay. When somebody else changed the file in the meantime, nothing is overwritten.

After the commit, Labstead asks Argo CD or Flux to sync and waits until the app runs.

## Which files

Found by itself: plain manifests, Kustomize with images and patches, values files, values inside an Argo CD Application or a Flux HelmRelease, and Compose files.

A value that only exists inside a chart cannot be found. The message then says what to add to the values by hand.

## Going back

**Changes** in the window of an app shows its commits, also those made by hand. **Roll back** makes a new commit that undoes one of them.

Argo CD can also roll back by itself. Its automatic sync is then paused, until it is resumed.

## Settings in git

Settings, plugins and pages are one file, `homelab.yaml`, see [Configuration](configuration.md#homelabyaml). Copy it into git to keep it. Labstead does not read it from git.
