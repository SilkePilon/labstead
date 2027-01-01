# Loki

The logs that [Loki](https://grafana.com/docs/loki/latest/) keeps, in the window of the app they belong to.

Loki adds no apps. It gives logs to apps that are here already, when no other plugin can read them: an app that is only known by its address, or one on a machine the site cannot reach. Docker and Kubernetes show their own logs, which are faster, so those stay first.

## Connect

Enter the address, usually port 3100. Loki itself has no password. Fill in a user and password when a proxy asks for them, and the tenant when Loki has `auth_enabled`.

## How logs find their app

| App | Label in Loki |
|---|---|
| With containers or pods | `container_name`, `container` or `pod` is the name of a container of the app |
| Without | `service_name`, `app`, `compose_service` or `job` is the name of the app |

`compose_project` or `namespace` has to fit too when Loki has it. Logs that could belong to two apps are not shown with either. Apps without a line in the last day have no logs here.

## What it reads

| What | How often | Requests |
|---|---|---|
| Which streams exist | 5 minutes | 1 |
| Lines, from the last 7 days when no time is chosen | When a log is opened | 1 |
| New lines, while a log is open | 2 seconds | 1 |

It changes nothing.

## Tested with

Loki 3.7.11 in a container, on 2027-01-01, inside the whole site: an app known by its address, a stack with two containers, and following new lines.

Source: [HTTP API](https://grafana.com/docs/loki/latest/reference/loki-http-api/).
