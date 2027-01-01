# Values of fields

A plugin gives plain numbers in one unit. The site turns them into text with the units each person chose, so never send "2.2 GB" or "3 days ago".

| Field | Give | Example |
|---|---|---|
| `time` | Milliseconds since 1970 | `1798783200000` |
| `duration` | Milliseconds | `90_000` for 90 seconds |
| `bytes` | Bytes | `2 * 1024 ** 3` for 2 GiB |
| `rate` | Bytes per second | `1_250_000` for 10 Mb/s |
| `percent` | 0 to 100 | `42.5` |
| `temperature` | Degrees Celsius | `51` |
| `power` | Watt | `17.4` |
| `energy` | Kilowatt hour | `4.1` |
| `money` | Amount in the currency of the settings | `3.2` |
| `flag` | `true` or `false` | |

## Mistakes that happen often

- Services that answer in seconds. Multiply by 1000 for `time` and `duration`.
- Speeds in bits. Divide by 8 for `rate`.
- A share from 0 to 1. Multiply by 100 for `percent`.
- Leave a field out when the service does not know it. Do not send 0.
