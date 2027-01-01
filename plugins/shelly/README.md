# Shelly

Shows and switches [Shelly](https://www.shelly.com) devices over the home network, without the cloud: switches, plugs, lights, power, sensors and firmware. It works with the first generation and with all newer ones.

## Connect

Enter the address of one device. Put the addresses of the others in *Other devices*, with a comma between them. Give devices a fixed address in the router, otherwise they get lost after a while.

One password is used for all devices. Devices without a password work at the same time.

Devices on a battery sleep and do not answer. They are not for this plugin. Home Assistant hears them when they wake up.

## What is shown

- Every switch and light with its own name. A switch is a lamp when that is chosen in the settings of the device, and a plug otherwise.
- Power and energy. A meter for three phases counts as the whole home when there is one of them.
- Sensors that are connected to the device. Its own temperature inside is left out.
- New stable firmware.

## What it may do

Switch, set brightness, color and color temperature, and install stable firmware. Covers and garage doors have no buttons.

## Tested with

There was no real device. It was tested with a small fake that gives recorded answers of a 2PM Gen3, a Duo Bulb Gen3 and a Pro 3EM from the tests of Home Assistant, and answers from the documentation of a 1PM of the first generation, 2027-01-01.

## Missing

- Covers.
- Color of lights of the first generation.
- Bluetooth sensors behind a Shelly.

## Sources

- [API of new devices](https://shelly-api-docs.shelly.cloud/gen2/)
- [API of the first generation](https://shelly-api-docs.shelly.cloud/gen1/)
- [Recorded answers](https://github.com/home-assistant/core/tree/dev/tests/components/shelly/fixtures)
