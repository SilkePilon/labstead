# SearXNG

The number of search engines that are on, and which ones always fail. It never reads what people search for.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web interface, for example `http://192.0.2.10:8080` |

There is no key. Everything is on pages that are open to everyone who can reach SearXNG. This plugin only reads.

## What it reads

| Kind | How often | Requests |
|---|---|---|
| Statistics: engines, failing engines. Needs attention: engines that always fail | 15 minutes | 2 |

SearXNG counts errors since its last start, and only while people search. An engine fails when every request to it ended in an error. Single engines often fail because a site blocks them, so it shows under *Needs attention* only when more than 2 fail. That number is a setting.

## Tested with

SearXNG 2027.1.1 in a container without internet, on 2027-01-01, with a search in which engines failed.

Sources: [configuration and errors](https://github.com/searxng/searxng/blob/master/searx/webapp.py), [how errors are counted](https://github.com/searxng/searxng/blob/master/searx/metrics/__init__.py).
