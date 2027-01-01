# Bitbucket Data Center

Repositories and pull requests of an own Bitbucket Data Center or Server. Other parts use it to read files, commit changes and open pull requests. For bitbucket.org there is [Bitbucket](../bitbucket/README.md).

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, with its path when it has one |
| HTTP access token | Created in *Manage account*, *HTTP access tokens*, with *Repository write* |

*Repository read* shows everything, but changes nothing. Tokens of a project or repository work too. Bitbucket does not let them merge, so merging then happens in Bitbucket.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Repositories | 2 minutes | 1 per 100 repositories, 300 at most |
| Pull requests | 1 minute | 1 per repository for 15 repositories, the ones of the apps first, and 1 per open pull request |
| Changes | 2 minutes | 1 per repository, for the same 15 |

Builds run in other programs, such as Bamboo or Jenkins. Their result is shown as the checks of a pull request.

## Actions

Merge and decline a pull request. Merging uses the strategy of the repository, and removes the branch when the site made it.

## Changes to files

The site reads and commits with git itself, with the same token. Several files go into one commit, and a file that changed in the meantime is never overwritten. The author is the account of the token, or **Email of the author** from the settings.

## Tests

`pnpm exec vitest run bitbucket-server` in `plugins`. Bitbucket Data Center needs a license, so the tests use a fake with a real git repository behind it. Its calls and answers were compared with the [official description of the API](https://developer.atlassian.com/server/bitbucket/rest/) of version 11.0 on 2027-01-01. It was not tried with a real server.

Sources: [API](https://developer.atlassian.com/server/bitbucket/rest/), [HTTP access tokens](https://confluence.atlassian.com/bitbucketserver/http-access-tokens-939515499.html).
