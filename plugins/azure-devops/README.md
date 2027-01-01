# Azure DevOps

Repositories, pull requests and pipelines of an organization in Azure DevOps, or of a collection on an Azure DevOps Server. Other parts use it to read files, commit changes and open pull requests.

## Connect

| Field | Value |
|---|---|
| Organization | `https://dev.azure.com/` and the name. For an own server the address of the collection, such as `https://devops.example.com/DefaultCollection` |
| Personal access token | Created in the user settings, *Personal access tokens* |

The token needs *Code*, *Read & write* and *Build*, *Read & execute*. With *Read* for both everything is shown, but nothing can be changed.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Repositories | 5 minutes | 1 per project, for the 15 that changed last |
| Pull requests | 2 minutes | 1 per project, and 1 per open pull request for its policies |
| Changes | 5 minutes | 1 per repository, 15 at most |
| Builds | 2 minutes | 1 per project |

## Actions

Merge and abandon a pull request, retry and cancel a build. Merging uses the default of Azure DevOps and removes the branch when the site made it. When a branch policy is not met, the reason is shown, for example a missing review. Policies are never bypassed.

## Changes to files

The site reads and commits with git itself, with the same token. Several files go into one commit, and a file that changed in the meantime is never overwritten. The author is the account of the token.

## Tests

`pnpm exec vitest run azure-devops` in `plugins`. Azure DevOps cannot run at home, so the tests use a fake with a real git repository behind it. Its calls and answers were compared with the [official descriptions of the API](https://github.com/MicrosoftDocs/vsts-rest-api-specs) on 2027-01-01. It was not tried with a real organization.

The name and address of the account come from `_apis/connectionData`, which is not in that description, but the official client uses it. Without an answer the author is the person who asked.

Sources: [API](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/), [personal access tokens](https://learn.microsoft.com/en-us/azure/devops/organizations/accounts/use-personal-access-tokens-to-authenticate).
