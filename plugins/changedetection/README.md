# changedetection.io

Watched pages that changed and that nobody looked at yet, pages that cannot be read, and the state of the checks.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:5000` |
| API key | From *Settings*, *API* |

There is one key for everything. When the site can look into the container, it reads the key from `/datastore/changedetection.json` after a click.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| To-dos: changed pages. Statistics, the job *Check of pages*, and pages that cannot be read | 2 minutes | 2 |

What people watch can be personal. So at first there are only numbers. With the setting *Titles of pages* every page is there on its own, with its title: as a to-do when it changed, and as a job with the time and error of the last check. That shows at most 200 pages, the failing ones first. Texts and differences of pages are never read.

## Actions

| Action | What |
|---|---|
| Complete | Marks a change as viewed. Without titles it marks all of them |
| Run now | Checks one page, or all pages that are not paused |
| Disable, Enable | Pauses and resumes one page. Only with titles |

## Tested with

changedetection.io 0.71.5 in a container without internet, on 2027-01-01: a page that changed, a calm one, a missing one, all actions and a wrong key.

Source: [API](https://changedetection.io/docs/api_v1/index.html).
