# Mosquitto

Shows if the MQTT broker [Mosquitto](https://mosquitto.org) runs, how many clients are connected and how many messages arrive per minute.

It reads only the topics under `$SYS` in which the broker tells about itself. It never reads messages of devices.

## Connect

Enter the address of the broker, usually port 1883, or 8883 with TLS. Use the normal port, not the one for websockets.

Create an own user for this site. With an access list the user needs to read `$SYS/#`:

```
user labstead
topic read $SYS/#
```

This plugin changes nothing.

## Tested with

| Version | How |
|---|---|
| 2.1.4 | The real broker in a container, with a login, 2027-01-01 |

Other brokers work when they use the same topics below `$SYS/broker`. EMQX and VerneMQ use others.

## Missing

- Names of the clients. Mosquitto does not share them in these topics.

## Sources

- [Topics of the broker](https://mosquitto.org/man/mosquitto-8.html), section "Broker Status"
