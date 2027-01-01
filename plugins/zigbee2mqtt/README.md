# Zigbee2MQTT

Shows the devices of [Zigbee2MQTT](https://www.zigbee2mqtt.io): which ones answer, their sensors, their batteries and new firmware. It talks to the web page of Zigbee2MQTT, so it needs no access to the MQTT broker.

## Connect

Enter the address of the web page, usually port 8080. A token is only needed when `auth_token` is set under `frontend` in `configuration.yaml`.

Zigbee2MQTT only knows that a device is gone when `availability` is enabled in its configuration. Without it all devices count as online.

Sensors that have the same device share its name. That way the temperature and humidity of one room stand together.

When Home Assistant gets its devices from Zigbee2MQTT and is connected too, sensors appear twice. Then turn one of the two plugins off.

## What it may do

- Let new devices join for a while, 2 minutes unless another time is chosen, and stop that again.
- Install firmware. A device that is asleep has to be woken first, and the old firmware cannot come back.
- Restart Zigbee2MQTT.

## Tested with

| Version | How |
|---|---|
| 2.15.0 | The real web server of Zigbee2MQTT with made-up devices behind it, 2027-01-01 |

There was no Zigbee stick, so joining and installing were only tested against a fake that answers like the source code.

## Missing

- Switching lights and plugs.
- Groups and scenes.

## Sources

- [Messages](https://www.zigbee2mqtt.io/guide/usage/mqtt_topics_and_messages.html)
- [Source code](https://github.com/Koenkk/zigbee2mqtt) of the extensions `frontend`, `bridge`, `availability` and `otaUpdate`
