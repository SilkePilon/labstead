# Forgejo

Repositories, pull requests, builds and releases of a Forgejo, Gitea or Codeberg account. Other parts use it to read files, commit changes and open pull requests.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `https://git.example.com` or `https://codeberg.org` |
| Access token | Created in *Settings*, *Applications* |

The token needs *Read and write* for *repository* and *Read* for *user*. With *Read* for *repository* everything is shown, but nothing can be changed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Repositories | 2 minutes | 1 per 50 repositories, 200 at most |
| Pull requests | 1 minute | 1 per repository with open pull requests, and 1 per pull request for its checks |
| Changes | 2 minutes | 1 per repository that changed since the last time, for the 15 newest |
| Builds | 1 minute | 1 per repository with Actions, for the 15 newest |
| Releases, as events | 30 minutes | 1 per repository with releases |

## Actions

Merge and close a pull request, retry and cancel a build. Retry and cancel need a version whose API has them. Merging uses the merge style that is set in the repository and removes the branch.

## Changes to files

- Several files go into one commit. The server compares every file with what was read before, so a file that changed in the meantime is never overwritten.
- A branch that does not accept a push is reported as protected.

## Tests

`pnpm exec vitest run forgejo` in `plugins`. `real.test.ts` runs the list for every git plugin against the Forgejo of the mock homelab and the Gitea of `lab/gits up gitea`. Without them it is skipped. Tested with Forgejo 17.0.4 and Gitea 29.0.0 on 2027-01-01. Builds are tested with answers in the shape of the API description, because Actions are off there.

Gogs has other calls. It works with the plugin [Git](../git/README.md).

Sources: [Forgejo API](https://codeberg.org/api/swagger), [Gitea API](https://docs.gitea.com/api/), [token scopes](https://forgejo.org/docs/latest/user/authentication/token-scope/).
