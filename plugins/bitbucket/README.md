# Bitbucket

Repositories, pull requests and pipelines of bitbucket.org. Other parts use it to read files, commit changes and open pull requests. For an own server there is [Bitbucket Data Center](../bitbucket-server/README.md).

## Connect

| Field | Value |
|---|---|
| Email of the account | The address of the Atlassian account. Empty for an access token of a repository, project or workspace |
| API token | Created under *Security*, *Create and manage API tokens*, with *Create API token with scopes* |

Scopes:

| Scope | For |
|---|---|
| `read:workspace:bitbucket` | Finding the workspaces |
| `read:repository:bitbucket`, `write:repository:bitbucket` | Files and commits |
| `read:pullrequest:bitbucket`, `write:pullrequest:bitbucket` | Pull requests |
| `read:pipeline:bitbucket`, `write:pipeline:bitbucket` | Builds |

Without the `write` ones everything is shown, but nothing can be changed. An access token cannot list its workspaces. They come from the addresses of the apps, or from the setting **Workspaces**.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Repositories | 5 minutes | 1, and 1 per workspace for the 50 newest |
| Pull requests | 5 minutes | 1 per repository for the 12 newest, and 1 per open pull request |
| Changes | 5 minutes | 1 per repository that changed since the last time |
| Builds | 5 minutes | 1 per repository that changed in the last 30 days, 12 at most |

Bitbucket allows 1,000 requests per hour.

## Actions

Merge and decline a pull request, run a pipeline again and stop it. Merging uses the strategy that is set for the branch, and removes the branch when the site made it.

## Changes to files

The site reads and commits with git itself, with the same token. Several files go into one commit, and a file that changed in the meantime is never overwritten. The author is the person who asked. With **Email of the author** in the settings Bitbucket links the commits to that account.

## Tests

`pnpm exec vitest run bitbucket/` in `plugins`. There is no Bitbucket Cloud to run at home, so the tests use a fake with a real git repository behind it. Its calls and answers were compared with the [official description of the API](https://api.bitbucket.org/swagger.json) on 2027-01-01. It was not tried with a real account.

Sources: [API](https://developer.atlassian.com/cloud/bitbucket/rest/intro/), [API tokens](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/), [git with API tokens](https://support.atlassian.com/bitbucket-cloud/docs/using-api-tokens/).
