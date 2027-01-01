# Seafile

The number of files, libraries, users and connected devices, and the storage they use. It never reads names of files.

## Connect

| Field | Value |
|---|---|
| Address | The address of Seafile, for example `https://files.example.com` |
| Web API token | From *Settings* of the account, under *Web API Auth Token* |

Seafile has one token for each account, and it can do everything the account can do. Only an admin sees the whole server. With another account the plugin shows its own libraries and its storage limit.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics, and a folder with the 50 largest libraries. For an account that is no admin also its limit | 15 minutes | 2, or 3 without admin rights |

The names of libraries are shown, for example in the disk usage of the site. Encrypted libraries count too, without their content.

## Tested with

Seafile 13.0.32 (community edition) with MariaDB and Redis in a container without internet, on 2027-01-01: an admin with a library and a file, another account, and a wrong token. Limits and several libraries are tested with made-up answers.

Sources: [Web API](https://seafile-api.readme.io/), [system information](https://github.com/haiwen/seahub/blob/HEAD/seahub/api2/endpoints/admin/sysinfo.py).
