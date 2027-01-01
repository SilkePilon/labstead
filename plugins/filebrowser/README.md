# File Browser

Free space, and the number of shares and users. It never reads names of files.

File Browser is archived since September 2026 and gets no security fixes any more. [FileBrowser Quantum](../filebrowser-quantum) is a program with its own plugin that is still maintained.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| User name and password | An own account for this site, without any permission |

File Browser has no keys, so the site signs in with the account. An account without permissions sees the free space. An administrator is needed for the number of users and shares.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: free space, shares, users | 10 minutes | 3 |

## Tested with

File Browser 2.63.23 in a container without internet, on 2027-01-01: an administrator, an account without permissions and a wrong password.

Source: [its routes](https://github.com/filebrowser/filebrowser/blob/HEAD/http/http.go).
