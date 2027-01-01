# Alerts

Everything that is wrong, or soon will be, is in **Needs attention**. An alert is sent when something new appears there.

![Needs attention](../../.github/media/alerts.webp)

## What gives an alert

- An app, machine, platform or connection that stopped working.
- A limit that is passed: disks, memory, temperature, restarts, batteries, certificates and others.
- A failed job, and updates to review. Both can be turned off.

Change the limits in the settings under **Alerts**. The list with the defaults is in [Configuration](configuration.md#attention).

Every app with an address is checked once a minute.

## Where alerts go

Push messages in the browser are built in. Turn them on for each device in the settings under **Alerts**. Three things are needed:

- HTTPS, see [Behind a proxy](proxy.md).
- On an iPhone or iPad, the site on the home screen: **Share**, **Add to Home Screen**. Open it from there.
- Permission in the browser.

**Send test message** shows if it works.

Every other channel is a plugin. The group **Notifications** in the [map of plugins](../../README.md) shows which are included. When that group is not there, there are none yet.

## Fewer messages

- Problems that start within a few seconds are one message.
- An alert that stays open is repeated once a day.
- **Quiet hours** hold back everything. What is still open afterwards follows then.
- The bell next to an alert mutes it for an hour, 8 hours, a day or a week. **Mute alerts** mutes all.
- The plugin of a machine or app has an own switch for alerts.

A machine that sleeps on purpose gives no alert when **Usually** is set to "Sleeps or is switched off" in its SSH connection.
