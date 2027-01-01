# FlareSolverr

Shows if FlareSolverr answers. Prowlarr and Jackett need it for some indexers.

## Connect

Only the address, for example `http://192.0.2.10:8191`. FlareSolverr has no sign-in.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| State, as an app | 1 minute | 1 |

The state joins the app that Docker or Kubernetes already shows, because both name the same address.

## Tested with

- FlareSolverr 3.5.2 in a container. A server that does not answer is tested with composed answers.

Source: [README of FlareSolverr](https://github.com/FlareSolverr/FlareSolverr).
