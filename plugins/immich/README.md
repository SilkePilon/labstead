# Immich

Photos, videos, the storage of every user and the job queues of Immich. It only asks for numbers, never for a photo, a name of a file or a place.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:2283` |
| API key | Made by an admin account, because only an admin can see statistics and queues |

The smallest set of permissions:

| Permission | For |
|---|---|
| `server.about`, `server.statistics`, `server.storage`, `queue.read` | Everything that is shown |
| `queue.update` | To pause and resume queues |
| `job.create` | To start queues |

Without the last two the buttons are not there.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: photos, videos, users, storage used, free space | 15 minutes | 2 |
| The library with the storage of every user | 15 minutes | The same |
| Storage limit of users that have one | 15 minutes | The same |
| Job queues: waiting, in progress and failed | 30 seconds | 1 |

Queues that people rarely see, such as notifications, only show when they have work or failures. The queue for database copies is left out.

Immich does not tell if machine learning answers. When smart search, face detection or text recognition fail together, the site says that this may be the reason.

## Actions

| Action | What |
|---|---|
| Run now | Clears the list of failed tasks and adds everything that is missing |
| Disable, Enable | Pauses and resumes the queue |

## Tested with

Immich 4.0.1 in a container without internet and without machine learning, on 2027-01-01: a wrong key, a key without the two optional permissions, counts, queues, pausing, resuming and starting. Storage limits are tested with a made-up answer. Immich 2.4 or newer is needed.

Sources: [API description](https://github.com/immich-app/immich/blob/HEAD/open-api/immich-openapi-specs.json), [queue service](https://github.com/immich-app/immich/blob/HEAD/server/src/services/queue.service.ts).
