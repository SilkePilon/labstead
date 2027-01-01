# evcc

Shows the charging points of [evcc](https://evcc.io) with the car at them, the power of the home, solar power and the home battery.

## Connect

Enter the address of evcc, usually port 7070. It needs no password: the password of evcc only protects its configuration.

## What is shown

- **Charging points**: if a car charges, its battery and limit, the power and the time left.
- **Power**: the home with everything that charges, and each charging point in it. Heat pumps and heating rods that evcc controls are only shown here.
- **Numbers**: solar power, the home battery and the share of the sun in the last 30 days.

## What it may do

Set the charge mode of a charging point: off, solar or fast. New versions of evcc call solar "Smart".

## Tested with

| Version | How |
|---|---|
| 0.322.0 | The real program in its demo mode, 2027-01-01 |

Versions before 0.207 pack their answer differently. That is handled, but was not tried.

## Missing

- Charge limits and plans.
- Sessions and costs.

## Sources

- [REST API](https://docs.evcc.io/en/integrations/rest-api)
- [API description](https://github.com/evcc-io/evcc/blob/master/server/openapi.yaml)
