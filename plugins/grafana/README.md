# Grafana

Firing alerts, data sources that fail, and links to the dashboards of [Grafana](https://grafana.com/docs/grafana/latest/).

## Connect

Create a service account with the role **Viewer** and a token for it, under Administration, Users and access, Service accounts. Viewer is enough for everything that is shown. To mute alerts from here, choose the role **Editor**, which can also change dashboards and alert rules.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| App: state and version | 1 minute | 1 |
| Issue: firing alerts of Grafana itself | 30 seconds | 1, and 1 more when an alert is muted |
| Check: every data source, up to 40 | 5 minutes | 1, and 1 per data source |
| Dashboard, up to 500, starred ones first | 15 minutes | 1 |

- A data source of a type that has no health check is counted, but has no check.
- An alert leads to its panel, or to its rule.
- The plugin Alertmanager can receive the same alerts from Grafana. It leaves them out when this plugin shows them.
- Alerts of another Alertmanager that is added to Grafana as a data source are left out. Connect that one with the plugin Alertmanager.

## Actions

| Action | Role |
|---|---|
| Star and remove a star | Viewer |
| Mute and unmute an alert | Editor |

The stars belong to the service account, so they do not change the stars of anybody else. Only silences that were made here can be removed here.

## Tested with

Grafana 13.4.1 and 10.4.19 in containers, on 2027-01-01, with a Viewer and an Editor: reading and every action. With 13.4.1 also a wrong token and an action the Viewer may not do.

Sources: [HTTP API](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/), [permissions](https://grafana.com/docs/grafana/latest/administration/roles-and-permissions/access-control/custom-role-actions-scopes/). The documentation does not say which role may read alerts, that was found by trying.
