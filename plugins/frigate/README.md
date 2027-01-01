# Frigate

Shows the cameras of [Frigate](https://frigate.video): if they work, if they record and what they detected today. It also shows how fast the detector is and how much room is left for recordings.

It never asks for a picture, a clip or a recording.

## Connect

| Port | What to enter |
|---|---|
| 8971 | The name and password of a user of Frigate |
| 5000 | Nothing. This port has no login, so do not open it outside the network of the containers |

The role *viewer* sees everything. Only the role *admin* can switch recording.

Detections are counted from midnight in the time zone of this site.

## What it may do

Start and stop the recording of a camera. Frigate only allows this for cameras that have recording in its configuration, and forgets it after a restart.

## Tested with

| Version | How |
|---|---|
| 0.18.4 | The real program in a container with a generated video, on both ports, 2027-01-01 |

Older versions from 0.14 have the same answers in their source, but were not tried.

## Missing

- Names of faces and number plates are left out on purpose.
- Marking detections as reviewed.

## Sources

- [API](https://docs.frigate.video/integrations/api/frigate-http-api)
- [Source code](https://github.com/blakeblackshear/frigate) of the login, the statistics and the websocket
