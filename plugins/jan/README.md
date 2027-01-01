# Jan

Lets the assistant answer with a model in [Jan](https://www.jan.ai) on a PC. No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where the server of Jan answers, for example `http://192.0.2.10:1337` |
| API key | The one from the settings of the server |

Jan runs on a PC and not in a container, and it does not say who it is without a key. So it is not found by itself.

## Prepare Jan

Open Settings, then Local API Server. Set Server Host to `0.0.0.0`, enter an API Key and leave API Prefix on `/v1`. Jan [refuses names it does not know](https://www.jan.ai/docs/desktop/api-server), so use the IP address or add the name to Trusted Hosts.

## Models

Jan does not say which models can use tools, so all are shown. Turn off *Execute Tools on Server*.

## Tested with

Not with a real Jan, because it is a program with windows. The fake follows the documentation of Jan, read on 2027-01-01.

`pnpm exec vitest run jan/` in `plugins` runs the tests.
