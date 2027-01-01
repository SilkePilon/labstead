# Nextcloud

Active users, files, free space, apps with an update and what Nextcloud itself warns about. It never reads names of files, messages or calendars.

## Connect

| Field | Value |
|---|---|
| Address | The address of Nextcloud, for example `https://cloud.example.com` |
| Monitoring token | A token of your choice, set with `occ config:app:set serverinfo token --value yourtoken` |
| Admin name and app password | Optional. Needed for the warnings and for background jobs |

The token can only read numbers, so it is the better choice. One of the two is enough. An app password of an admin can do everything that admin can do, and Nextcloud has no smaller right that shows the warnings.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Needs attention: maintenance mode, and an update that has to finish | 2 minutes | 1 |
| Needs attention: background jobs that did not run for an hour, and setup warnings | 1 hour, only with an app password | 1, Nextcloud needs a few seconds for it |
| Statistics: active users today, files, free space, users | 5 minutes | 1 |
| Apps with an update | 12 hours | 1. Nextcloud asks its app store then |

The setup warnings are one line with the first four names. Advice that Nextcloud marks as information is left out.

## What is missing

- Apps are updated in Nextcloud, not from here.
- A new version of Nextcloud itself is not shown. For a container the site finds it through the image.

## Tested with

Nextcloud 34.0.6 in a container without internet, on 2027-01-01: the token alone, an app password, a wrong password, maintenance mode, and background jobs that did and did not run. App updates are tested with a made-up answer, because the app store could not be reached.

Sources: [serverinfo](https://github.com/nextcloud/serverinfo#api), [setup checks](https://github.com/nextcloud/server/tree/HEAD/apps/settings/lib/SetupChecks).
