# Home Assistant

Shows what people look at in [Home Assistant](https://www.home-assistant.io): lights and plugs, scenes and scripts, sensors, cameras, printers, power, automations, repairs and updates. With Home Assistant OS it also shows add-ons.

## Connect

Enter the address of Home Assistant, usually port 8123, and a long-lived access token. The token is made in the profile of a user, under *Security*.

A token may do everything its user may do. Home Assistant has no read-only tokens. A user who is not an administrator works too, but then updates, add-ons and the last runs of automations are missing.

Version 2023.3 or newer is needed.

## What is shown

A home can have thousands of entities. This plugin leaves out everything that is hidden, disabled, diagnostic or a setting, and then picks:

| Shown | From |
|---|---|
| Lights | Lights, groups, and switches that are an outlet, measure power or are named after a lamp or plug |
| Sensors | Temperature, humidity, air quality, motion, doors, windows, leaks, smoke and gas |
| Locks and alarms | Locks, alarm systems, gates and garage doors. Only their state |
| Batteries | The battery of a device belongs to its first sensor. A device without sensors gets its own line. Phones, robots and other things that charge themselves are left out |
| Scenes | Own scenes and scripts. Scenes of a bridge such as Hue only after they were used once |
| Power | The sources and devices of the energy settings, when their power in watts is known |
| Printers | IPP, PrusaLink, OctoPrint and Bambu Lab |
| Automations | The last runs and their errors |
| Issues | Repairs, an alarm that was triggered, and devices that say that their battery is low |
| Updates | Everything with an update: Home Assistant itself, add-ons, HACS and firmware |

Rooms are the areas of Home Assistant, in the same order. Names come from Home Assistant too, so rename things there. A sensor has the name of its device when that is clear enough. The temperature inside a dishwasher or another machine does not count for its room.

A device that disappears while Home Assistant starts is shown as offline until it is back.

Changes arrive at once through the websocket. Measured values are sent at most every 10 seconds.

## What it may do

- Switch lights and plugs, and set brightness, color and color temperature.
- Start scenes and scripts.
- Run, enable and disable automations.
- Install updates. It never makes a backup first.
- Start, stop and restart add-ons.

Locks, alarms, gates and garage doors have no buttons.

## Tested with

| Version | How |
|---|---|
| 2026.12.4 | The real program in a container with its demo devices, 2027-01-01 |

Add-ons, the updates of Home Assistant OS, HACS and real printers were only tested with a small fake, built from the source code of Home Assistant.

## Missing

- How green the power is. Electricity Maps in Home Assistant only tells the share of fossil fuel, and the rest is not all renewable.
- Recording of cameras. Home Assistant wants a path of a file for it.
- Detections of cameras. The Frigate plugin has them.
- Logs of add-ons.

## Sources

- [Websocket API](https://developers.home-assistant.io/docs/api/websocket)
- [Source code](https://github.com/home-assistant/core) of the components `websocket_api`, `config`, `trace`, `repairs`, `energy`, `update` and `hassio`
