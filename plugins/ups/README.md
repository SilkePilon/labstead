# UPS

Shows every UPS of a [NUT](https://networkupstools.org) or [apcupsd](http://www.apcupsd.org) server.

## What it shows

- Charge, time left, load, power and input voltage of each UPS.
- Power outages with their start and end. apcupsd keeps its own list. For NUT they are written down while the site runs.
- A worn battery, a failed battery test, too much load and a battery that is almost empty.

When the server loses contact with a UPS, the UPS is offline and its last charge stays.

## Connect

Enter the address of the machine the UPS is connected to. Port 3493 of NUT and port 3551 of apcupsd are tried by themselves.

The server has to listen on the network:

| Server | File | Line |
|---|---|---|
| NUT | `/etc/nut/upsd.conf` | `LISTEN 0.0.0.0 3493` |
| apcupsd | `/etc/apcupsd/apcupsd.conf` | `NISIP 0.0.0.0` and `NETSERVER on` |

Reading needs no user. NUT sends passwords without encryption, so only use it inside the home network.

## What it can do

With a user of NUT: test the battery and mute the alarm, when the UPS supports it. NUT only checks the password when a command runs, so a wrong password shows up then. apcupsd has no commands.

```ini
[labstead]
  password = choose-one
  instcmds = test.battery.start.quick
  instcmds = test.battery.start
  instcmds = beeper.mute
```

## Tested with

| Program | Version | How |
|---|---|---|
| NUT | 2.8.1 | Real server with the `dummy-ups` driver, 2027-01-01 |
| apcupsd | 3.14.14 | Real server without a battery, 2027-01-01 |

The values of a real battery in apcupsd, and both commands, are only tested with made-up answers.

## Missing

- A UPS that never tells its charge, such as one on a simple serial cable, is not shown.
- Encrypted connections to NUT.

## Sources

- [NUT network protocol](https://networkupstools.org/docs/developer-guide.chunked/net-protocol.html)
- [apcupsd manual](http://www.apcupsd.org/manual/manual.html)
