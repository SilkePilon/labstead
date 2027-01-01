# ESPHome

Shows the devices of the [ESPHome](https://esphome.io) dashboard: which ones are online, and which ones run firmware that is older than ESPHome itself.

## Connect

Enter the address of the dashboard, usually port 6052. A user and password are only needed when the dashboard was started with them.

ESPHome does not say why a device is offline. Battery devices that sleep most of the time are offline too.

The version of the running firmware comes from the device. A device that was never seen by the dashboard has no version, and then no update is shown.

## What it may do

Install new firmware. ESPHome compiles it first, which takes several minutes on a small computer, and sends it over the network. The old firmware cannot come back. Devices that are offline cannot be updated.

## Tested with

| Version | How |
|---|---|
| 2026.12.3 | The real Device Builder in a container with made-up devices, 2027-01-01 |
| 2025.11.0 | The real older dashboard in a container, 2027-01-01 |

Compiling was started on the real program, but ended there because the container had no internet. Installing was only tested against a fake, because there was no real device. None of the made-up devices was online.

## Missing

- New devices that wait to be adopted.
- Logs of devices.

## Sources

- [Source code](https://github.com/esphome/device-builder) of the Device Builder, in `api/legacy.py`
- [Source code](https://github.com/esphome/esphome/blob/2025.11.0/esphome/dashboard/web_server.py) of the older dashboard
