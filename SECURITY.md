# Security

## Reporting a problem

Send a [private report](https://github.com/SilkePilon/labstead/security/advisories/new) on GitHub. Don't open an issue for it. Include the version, how Labstead is installed, and the steps to reproduce the problem.

## Supported versions

Fixes go into the latest version.

## What counts

Labstead can control a whole homelab, so these matter most:

- Getting in without signing in, or doing more than an account may do
- A plugin that reaches something outside its box or outside its allowed addresses
- Passwords and keys that end up in the browser, the log or a plugin
- Another website that can use the session of somebody who is signed in

Somebody who may already use the Docker socket, the helper container or a terminal is root on that machine. That is how those work, and not a problem by itself.
