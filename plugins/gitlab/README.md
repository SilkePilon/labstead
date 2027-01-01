# GitLab

Projects, merge requests, pipelines and releases of gitlab.com or an own GitLab server. Other parts use it to read files, commit changes and open merge requests.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `https://gitlab.com` |
| Access token | A personal, group or project access token. The button in the guide opens the form with the name and scope filled in |

The scope `api` is needed to change anything. With `read_api` everything is shown, but nothing can be changed. Changing files needs the role Developer or higher. A token lasts 365 days at most, and the connection shows the date in the last 14 days.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Projects | 2 minutes | 1, for the 100 that were active last |
| Merge requests | 1 minute | 1, and 1 per open merge request for its pipeline, 20 at most |
| Commits | 2 minutes | 1 per project that changed since the last time, for the 15 newest |
| Pipelines | 1 minute | 1 for each of the 15 newest projects |
| Releases, as events | 1 hour | 1 for each of the 15 newest projects |

## Actions

Merge and close a merge request, retry and cancel a pipeline.

## Changes to files

- Several files go into one commit. Every file is compared with what was read before and is sent with its last commit, so GitLab refuses it when it changed in the meantime.
- Commits and merges are sent one after another. A GitLab that is set up for little memory stops answering when it gets several at once.
- A branch that does not accept a push is reported as protected.
- Own branches start with `labstead/` and are removed after the merge.
- A merge that is blocked tells the reason that [GitLab gives](https://docs.gitlab.com/api/merge_requests/#merge-status).

## Tests

`pnpm exec vitest run gitlab` in `plugins`. `plugin.test.ts` uses answers in the shape of the [official API description](https://gitlab.com/gitlab-org/gitlab/-/blob/master/doc/api/openapi/openapi_v3.yaml). `real.test.ts` runs the list for every git plugin against a real server: `lab/gits up gitlab` starts one and needs 5 GB of memory. Tested with GitLab CE 19.7.0 on 2027-01-01, with a token of a group and of a project.
