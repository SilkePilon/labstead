# Whisparr

The queue, missing and upcoming scenes, the size of every site and problems of Whisparr 2. It has the same API as Sonarr, so the plugin uses the same code and has the same actions.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:6969` |
| API key | *Settings*, *General*, *API Key* under *Security* |

The key can be read from `/config/config.xml` or `WHISPARR__AUTH__APIKEY`. Whisparr 3 has another API and is refused with a clear message.

## Tested with

- Whisparr 2.0.0.2130 in a container, a new installation without sites: connecting and every reading.
- Sites, scenes and version 3 are tested with composed answers. The actions are tested in the plugins for Sonarr, Radarr and Lidarr.

Source: [Whisparr](https://github.com/Whisparr/Whisparr).
