# KoboldCpp

Lets the assistant answer with a model in [KoboldCpp](https://github.com/LostRuins/koboldcpp). No data leaves the network.

## Connect

| Field | Value |
|---|---|
| Address | Where KoboldCpp answers, for example `http://192.0.2.10:5001` |
| Password | Only when KoboldCpp was started with `--password` |

KoboldCpp in a container or on the network is found by itself.

## Prepare KoboldCpp

Start it with `--contextsize 16384` or more, and with `--jinja` for a model whose own template knows tools.

## Models

The loaded model is shown. KoboldCpp does not say whether it can use tools.

## Tested with

Not with a real server. The fake follows the source code of KoboldCpp, read on 2027-01-01.

`pnpm exec vitest run koboldcpp/` in `plugins` runs the tests.
