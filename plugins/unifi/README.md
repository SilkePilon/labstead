# UniFi Network

Access points, switches, gateways and every device on a UniFi network. Works with consoles, with UniFi OS Server and with UniFi Network that runs by itself, for example in a container.

## Connect

| Field | Value |
|---|---|
| Address | `https://192.0.2.1` for a console, `https://192.0.2.10:8443` for UniFi Network by itself |
| API key | For everything with UniFi OS. Made under Integrations |
| User name and password | For UniFi Network without UniFi OS, which has no keys |
| Site | Only when there are several sites and it is not the default one |

Use a local account with the role View Only, or Site Administrator to control devices. An account with two-factor login does not work.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine, for hardware of UniFi | 30 seconds | 1 |
| Update, for firmware | The same | None extra |
| Device | 30 seconds | 1, and the list of all known devices every 10 minutes |
| Internet | 1 minute | 1, only with a UniFi gateway |

- Hardware shows processor, load, memory and temperature when it reports them.
- Devices show their name, maker, signal, speed, and the access point or the port of the switch.
- Devices that are offline are shown for 7 days. This is a setting. Blocked ones are always shown.
- Hardware that is not adopted is left out.

UniFi has an official API. It knows no signal, speed, temperature, offline or blocked devices, and it needs one request for each piece of hardware. So reading goes through the calls that the web pages of UniFi use, with the same key or account. Restarts and ports use the official API when there is a key.

## Actions

Block, allow and reconnect a device, restart hardware, turn the PoE power of a port off and on, install firmware, and run a speed test on a gateway that can do that.

## Tested with

| What | How |
|---|---|
| UniFi Network 10.6.111 | In a container with its own demo mode on 2027-01-01: 7 pieces of hardware and 95 devices. Reading, block, allow, restart, port power, a wrong password |
| API key and console | Only with made-up answers, from the [official description](https://developer.ui.com/network) and the source of [aiounifi](https://github.com/Kane610/aiounifi) and [unpoller](https://github.com/unpoller/unifi) |
| Wi-Fi signal, temperature, internet line, speed test, firmware | Only with made-up answers, the demo mode has none |

## Missing

- Updates of UniFi OS and of UniFi Network itself. The container of UniFi Network gets updates like every other app.
- A second internet line is not shown apart.
- VPN servers, cameras of UniFi Protect and door access.
