# Git

Repositories and commits of any git server, over HTTPS or SSH. Other parts use it to read files and commit changes to apps. It is for servers without an own plugin: Gogs, GitBucket, OneDev, Soft Serve, cgit, or a bare repository on a machine.

GitHub, GitLab, Forgejo, Gitea, Codeberg, Bitbucket and Azure DevOps have their own plugins, which also know pull requests and builds.

## Connect

| Field | Value |
|---|---|
| Address | The server, such as `https://git.example.com` or `ssh://git@git.example.com:2222`. Or one repository, such as `ssh://git@git.example.com/srv/home.git` |
| User | For HTTPS |
| Key or token | A private key for SSH, a token or password for HTTPS. Empty when everybody may read |
| Passphrase of the key | Only when the private key has one |

Where the login comes from:

| Server | HTTPS | SSH |
|---|---|---|
| Gogs | *Your Settings*, *Applications*, *Generate New Token*. The token is the password | *Your Settings*, *SSH Keys* |
| GitBucket | *Account settings*. The password of the account | *Account settings*, *SSH Keys* |
| Soft Serve | | `ssh -p 23231 git.example.com user create labstead -k "<public key>"`, then `repo collab add <repository> labstead` |
| A machine | | Add the public key to `~/.ssh/authorized_keys` of a user with the shell `git-shell` |

The host key is remembered at the first connection. When it changes, the connection stops until somebody accepts the new one.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Repositories | 2 minutes | 1 per repository that an app comes from, and the ones in the settings |
| Changes | 2 minutes | 1 more when the main branch moved |

The site keeps a copy of each repository in its data folder, without checked out files.

## What it cannot do

There are no pull requests, builds and releases: git itself does not have them. Changes are always commits, also when **Save changes** is **Pull request**. Automatic changes that should wait for a review are then refused.

A server that only accepts commits with a known author needs **Email of the author** in the settings.

## Tests

`lab/gits up` starts the servers, `pnpm exec vitest run git` in `plugins` runs the list that every git plugin has to pass. Tested on 2027-01-01 with Gogs 0.14.4, GitBucket, Soft Serve 0.12.4, bare repositories with OpenSSH, and cgit 1.3.1 for reading. All of them are real. OneDev was only tested for being recognized and for its git address.

Sources: [git over the network](https://git-scm.com/book/en/v2/Git-on-the-Server-The-Protocols), [smart HTTP](https://git-scm.com/docs/http-protocol), [Soft Serve](https://github.com/charmbracelet/soft-serve), [Gogs](https://gogs.io/docs), [GitBucket](https://github.com/gitbucket/gitbucket/wiki).
