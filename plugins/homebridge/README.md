# Homebridge

Shows [Homebridge](https://homebridge.io) with its child bridges, the lights and sensors behind it, and new versions of Homebridge and its plugins. It uses the API of the Homebridge UI.

## Connect

Enter the address of the Homebridge UI, usually port 8581, and a user. Create an own user for this site without two-factor authentication. Leave the user empty when the login of the UI is turned off.

Restarting bridges and installing updates needs an administrator. Any user can see and switch accessories.

Rooms and names are the ones this user has on the page *Accessories*, and accessories that are hidden there stay hidden. Lights and sensors are only there when Homebridge runs in insecure mode, which is how the UI normally starts it.

Accessories of the type *Switch* are left out, because most of them are not lamps or plugs.

## What it may do

- Switch lights and outlets, and set brightness, color and color temperature.
- Restart Homebridge, and start, stop and restart child bridges.
- Install updates. Homebridge restarts what needs it, and the old version cannot come back from here.

Locks and garage doors have no buttons.

## Tested with

| Version | How |
|---|---|
| Homebridge 2.6.0 with UI 5.31.0 | The real program in a container with made-up accessories, 2027-01-01 |

Lights with color and sensors were only tested with made-up answers.

## Sources

- The API description of the UI itself, at `/swagger`
- [Source code of the UI](https://github.com/homebridge/homebridge-config-ui-x)
