# Prometheus

Machines, UPSes, targets that are down and own queries from [Prometheus](https://prometheus.io/docs/). Also for VictoriaMetrics, Thanos and Mimir, which answer the same way.

## Connect

| Program | Address |
|---|---|
| Prometheus | `http://192.0.2.10:9090` |
| VictoriaMetrics, single node | `http://192.0.2.10:8428` |
| Thanos | The address of the querier |
| Mimir | With `/prometheus` at the end. Fill in the tenant when there are several |

A user and password are only needed when Prometheus or a proxy asks for them.

Alerts of Prometheus come with the plugin Alertmanager.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Machine with a [node exporter](https://github.com/prometheus/node_exporter) | 30 seconds | 5 for all machines together, and 4 more every 5 minutes |
| UPS with a NUT or apcupsd exporter | 30 seconds | 1, and 1 more every 5 minutes. Without a UPS only that one |
| Issue: targets that are down, and the number of targets | 1 minute | 1, and 1 more when something is down |
| Statistics: own queries | 1 minute | 1 per query |
| History | When a chart is opened | 1 per chart |

- A machine that was there in the last day and stopped is offline. It is not shown as a target too.
- Targets that are down are shown once for each job. This can be turned off.
- Waiting for disks does not count as work of the processor. A disk at several places counts once, and network storage does not count.
- A machine is the same one as in other plugins when its host name or address fits.

## UPS

Nothing has to be filled in. A UPS is found when Prometheus asks one of these exporters:

| Exporter | Metrics |
|---|---|
| [HON95/prometheus-nut-exporter](https://github.com/HON95/prometheus-nut-exporter) | `nut_…` |
| [DRuggeri/nut_exporter](https://github.com/DRuggeri/nut_exporter) | `network_ups_tools_…` |
| [mdlayher/apcupsd_exporter](https://github.com/mdlayher/apcupsd_exporter) | `apcupsd_…` |

- Charge, load, power and the state come from the exporter. The time left is missing with the exporter of DRuggeri until `battery.runtime` is in `--nut.vars_enable`. Power needs `ups.realpower` or `ups.realpower.nominal`, and it is calculated from the load when only the second one is there.
- Power outages of the last 30 days are read from the history once, to half a minute. After that they are followed.
- A UPS whose exporter stops is offline, and its target is not shown as well.
- With the plugin UPS connected to the same NUT server it stays one UPS, and the battery can be tested.

## Own queries

Add a name, a query in PromQL and a unit in the settings. Each becomes a number with its history, for widgets and alerts. A query with several results gives up to 10 numbers. When a query is wrong, the site says what Prometheus answered.

It changes nothing.

## Tested with

Prometheus 3.17.0 and VictoriaMetrics 1.159.0 in containers with a real node exporter, on 2027-01-01: reading, history, a machine that stopped, targets that are down, and a wrong query. Thanos and Mimir were not tried, their documentation describes the same API.

A real NUT 2.8.1 server with simulated UPSes, read by prometheus-nut-exporter 1.2.1 and nut_exporter at once: reading, a power outage of 6 seconds, a low battery, and a driver that stopped. prometheus-nut-exporter also with a real APC Back-UPS and VictoriaMetrics, reading only. The apcupsd exporter is only tested with the answers of its own tests.

Sources: [API](https://prometheus.io/docs/prometheus/latest/querying/api/), [VictoriaMetrics](https://docs.victoriametrics.com/), [Mimir](https://grafana.com/docs/mimir/latest/references/http-api/).
