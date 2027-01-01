# Bazarr

Episodes and movies without the wanted subtitles, and problems of Bazarr and its providers.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:6767`. A base URL belongs to it |
| API key | *Settings*, *General*, *API Key* under *Security* |

Bazarr has one key, and it allows everything. When the app runs in a container the key can be read from `/config/config/config.yaml`, or from `config.ini` of older versions.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Missing subtitles and their number | 15 minutes | 2, the 50 newest episodes and movies |
| Health warnings and paused providers, as issues | 5 minutes | 2 |

## Actions

- Search again asks the providers for every missing language of one episode or movie. Newer versions search in a job, and the plugin waits up to two minutes for it.
- Reset providers uses paused providers again at once.

## Tested with

- Bazarr 1.6.3 in a container, connected to Sonarr and Radarr with a few open movies: every reading, both actions and a paused provider. The providers had no subtitles for these files, so a found subtitle is tested with composed answers.

`pnpm exec vitest run bazarr` in `plugins` uses answers in the shape of that version.

Sources: [API in the source code](https://github.com/morpheus65535/bazarr/tree/HEAD/bazarr/api), [wiki](https://wiki.bazarr.media).
