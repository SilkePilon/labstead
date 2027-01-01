# FileBrowser Quantum

The size and number of files of every source, free space, and sources that are missing. It never reads names of files.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |
| API token | From *Settings*, *API Tokens* |

The token only needs the permission *API*. It sees the sources of the account that made it, so an account without rights to change files is the best choice. A token always ends some day. The site asks for a new one then.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: files and free space. Folders: size and number of files of every source. Needs attention: a source that cannot be read | 5 minutes | 1 |

Sources on the same disk count once for the free space.

## Tested with

FileBrowser Quantum 2.1.1 in a container without internet, on 2027-01-01: a token with only *API*, and a wrong one. Several sources and a missing one are tested with made-up answers.

Source: [its routes](https://github.com/gtsteffaniak/filebrowser/blob/HEAD/backend/internal/web/httpRouter.go).
