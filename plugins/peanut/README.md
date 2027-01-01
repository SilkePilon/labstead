# PeaNUT

Shows every UPS that [PeaNUT](https://github.com/Brandawg93/PeaNUT) knows, from all its NUT servers.

## What it shows

- Charge, time left, load, power and input voltage of each UPS.
- Power outages with their start and end, written down while the site runs.
- A worn battery, a failed battery test, too much load and a battery that is almost empty.

## Connect

Enter the address of PeaNUT, and the name and password of its login page. Leave both empty when `AUTH_DISABLED` is `true`. PeaNUT has one account for everything.

Without PeaNUT, the plugin **UPS** reads a NUT server directly. Use one of the two, otherwise every UPS is listed twice.

## What it can do

Test the battery and mute the alarm, when the UPS supports it and the NUT user of PeaNUT may run commands.

## Tested with

PeaNUT 6.5.0, built from its source, with a real NUT 2.8.1 server and the `dummy-ups` driver, 2027-01-01. That driver has no battery test, so both commands are only tested with made-up answers.

## Sources

- [API of PeaNUT](https://github.com/Brandawg93/PeaNUT#api)
