# OctoPrint

Shows what a 3D printer behind [OctoPrint](https://octoprint.org) is doing: the file, the progress, the time left and errors.

## Connect

Enter the address of OctoPrint and an API key. A key is made under *User Settings*, *Application Keys*. It has the rights of its user. The group *Operators* is enough to see and control prints.

The name of the printer is the one under *Settings*, *Appearance*. A user who may not read settings sees "OctoPrint".

A paused print counts as a problem, because the printer waits for somebody.

## What it may do

Pause, resume and cancel a print. It cannot start one.

## Tested with

| Version | How |
|---|---|
| 2.0.3 | The real program in a container with its virtual printer, 2027-01-01 |

## Missing

- Temperatures of the nozzle and the bed.
- Updates of OctoPrint and its plugins.
- The camera.

## Sources

- [Job operations](https://docs.octoprint.org/en/main/api/job.html)
