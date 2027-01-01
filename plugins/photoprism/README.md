# PhotoPrism

The number of photos, videos, albums and people, photos that wait for a review, and the index. It never loads a photo, a title or a place.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:2342` |
| Access token | Made with a command, see below |

```sh
docker exec photoprism photoprism auth add -n labstead -s "metrics photos" -e -1 admin
```

The last word is the name of the account. The right `metrics` is enough to read all numbers. `photos` is needed to start and stop the index, and allows more than that, because PhotoPrism has nothing smaller. Without it the buttons are not there.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: photos, videos, albums, people, to review, storage used | 10 minutes | 1 |
| The index, as a job | 5 minutes | None |

PhotoPrism does not tell a token when it indexes by itself. So the job only knows the runs that were started from here. The storage is missing when PhotoPrism does not count it.

## Actions

| Action | What |
|---|---|
| Run now | Looks for new and changed photos, without removing anything |
| Stop | Stops the index |

## Tested with

PhotoPrism build 261223 in a container without internet, on 2027-01-01: both kinds of token, a wrong one, 12 photos, and a run of the index. Stopping, videos and storage are tested with made-up answers.

Sources: [metrics](https://github.com/photoprism/photoprism/blob/HEAD/internal/api/metrics.go), [index](https://github.com/photoprism/photoprism/blob/HEAD/internal/api/index.go), [access tokens](https://docs.photoprism.app/developer-guide/api/auth/).
