# Alertmanager

Shows alerts of Alertmanager, Prometheus, VictoriaMetrics and Grafana under "Needs attention", and sends them to the channels of the site. When the plugin Grafana is connected, it shows the alerts of Grafana and this one leaves them out.

## Connect

| Program | How |
|---|---|
| Alertmanager | Enter its address. The site reads the alerts every 30 seconds |
| Grafana | Connect without an address. Add a contact point of type *Webhook* with the *Address for calls* |
| Prometheus, vmalert without Alertmanager | Connect without an address. Use the *Address for calls* as address of an Alertmanager |

```sh
vmalert -notifier.url="ADDRESS"
```

A `webhook_config` of Alertmanager works with the same address, for a server that the site cannot reach.

## What it shows

- The title is the annotation `summary`, otherwise the name of the alert. The reason is `description`, otherwise the instance.
- `critical`, `page`, `error`, `high` and similar severities are outages. Everything else needs attention.
- `Watchdog`, `InfoInhibitor` and alerts with severity `info` or `none` are left out.
- Alerts that were sent and never ended are forgotten after 7 days without a new message.

## What it may do

Mute and unmute an alert, with a silence in Alertmanager. Silences that were made in Alertmanager itself are not removed. This needs the address of Alertmanager.

## Tested

With Alertmanager 0.35.1 in a container, 1 January 2027. `test/live.test.ts` does it again when `ALERTMANAGER_URL` is set. The requests of Grafana follow its documentation.
