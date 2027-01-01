# n8n

The workflows of [n8n](https://docs.n8n.io) with their last runs and failures.

## Connect

Create a key under Settings, n8n API, and choose its scopes:

| Scope | For |
|---|---|
| `workflow:list` and `execution:list` | Everything that is shown |
| `workflow:activate`, `workflow:deactivate` | Enable and disable |
| `execution:retry` | Retry run |
| `execution:stop` | Stop |
| `insights:read` | The number of runs in 7 days |

A button whose scope is missing is not shown. Keys of an older n8n without scopes can do everything. The API is not part of the free trial of n8n Cloud.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| App: state and version | 1 minute | 1, without the key |
| Workflow with its last 10 runs | 1 minute | 3, and the list of workflows every 10 minutes |
| Statistics: runs and failed runs in 7 days | 1 hour | 1 |

- Runs that somebody started by hand in the editor do not count, and neither do canceled ones.
- A failed run that was retried with success counts as a success.
- n8n sends complete workflows. Only the name, the description and if it is on are kept. The data of runs is never asked for.
- n8n counts the runs of a week once an hour, so they come later than the runs themselves.

## Actions

Enable, disable, stop, and retry the last failed run with the same data. The API of n8n cannot start a workflow, so there is no "Run now".

## Tested with

n8n 3.7.9 in a container, on 2027-01-01: reading, every action, a key with only two scopes, and a wrong key. Older versions are only tested with made-up answers.

Sources: [API](https://docs.n8n.io/api/), [its code](https://github.com/n8n-io/n8n/tree/master/packages/cli/src/public-api/v1).
