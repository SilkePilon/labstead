# GitHub

Repositories, commits, pull requests, workflow runs and releases. Other parts use it to read files, commit changes and open pull requests.

## Connect

| Field | Value |
|---|---|
| Access token | A fine-grained token. The button in the guide opens the form on GitHub with the name and permissions filled in |
| API address | Only for GitHub Enterprise Server, for example `https://github.example.com/api/v3` |

| Permission | Needed for |
|---|---|
| Contents, read and write | Reading files and commits, committing changes |
| Pull requests, read and write | Showing, opening, merging and closing pull requests |
| Actions, read and write | Showing, retrying and canceling workflow runs |
| Commit statuses, read | The result of other checks on a pull request |
| Metadata, read | GitHub always adds it |

With read access everything is shown, but nothing can be changed. A fine-grained token [cannot use the Checks API](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#fine-grained-personal-access-tokens-limitations), so the checks of a pull request then come from its workflow runs and commit statuses. A classic token with `repo` and `workflow` works too.

Public repositories work without a token when their names are in the setting *Repositories*. GitHub allows 60 requests an hour then.

### Sign in with a code

The sign-in with a code needs an OAuth app or GitHub App with *Device Flow* turned on. Put its client id in `src/client.ts` before building, then the sign-in appears. No secret is needed. Without a client id only the token is offered.

## Requests

GitHub allows 5,000 requests an hour with a token. Every read sends the tag of the last answer along, and an [unchanged answer does not count](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests-if-appropriate).

| Kind | How often | Requests |
|---|---|---|
| Repositories | 2 minutes | 1 |
| Pull requests | 2 minutes | 1 per repository with open issues or pull requests, 10 at most, and 2 per pull request for its checks |
| Commits | 5 minutes | 1 for each of the 10 newest repositories |
| Workflow runs | 2 minutes | 1 for each of the 10 newest repositories |
| Releases, as events | 1 hour | 1 for each of the 10 newest repositories |

When the limit is reached, no requests are sent until the time that GitHub gives. What is known stays visible.

## Changes to files

- Several files go into one commit, made with the Git database API. Every file is compared with what was read before, and the branch only moves forward, so nothing is overwritten.
- A branch that only accepts pull requests is reported as protected.
- Own branches start with `labstead/`. They are merged as one commit when the repository allows it, and removed afterwards.

## Tests

`pnpm exec vitest run github` in `plugins`. They run against fakes of GitHub on this machine, one of them with a real git repository behind it for the list that every git plugin has to pass. Nothing was tried with a real account or a GitHub Enterprise Server. `test/requests.json` holds the parameters and fields of every call, taken from the [official OpenAPI description](https://github.com/github/rest-api-description), and a test fails when a request does not fit.
