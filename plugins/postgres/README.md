# PostgreSQL

Connections, size, slow and blocked queries, replication and vacuum of a PostgreSQL server. Also for TimescaleDB, pgvector, PostGIS and the PostgreSQL of Immich.

## Connect

| Field | Value |
|---|---|
| Address | Host and port, for example `192.0.2.10:5432`. Without a port it is 5432 |
| User, password | Of a user with the role `pg_monitor` |
| Database | Optional. Only when this user may not sign in to `postgres` |

```sql
CREATE ROLE labstead LOGIN PASSWORD 'choose-a-password';
GRANT pg_monitor TO labstead;
```

**What this user can do:** read statistics of the whole server. It cannot read tables.

When the server runs in a container, the site can read `POSTGRES_USER` and `POSTGRES_PASSWORD` from it after a yes. That user is the administrator, so the one above is better.

## What it reads

| Data | How often |
|---|---|
| State, connections, slow and blocked queries, cache hits, replication | 30 seconds |
| Size of each database, vacuum | 15 minutes |

Each time it opens one connection and closes it again. Only views of PostgreSQL itself are read, never a table or the text of a query.

## Good to know

- A slow query runs for more than a minute at this moment.
- A copy of which the replication has stopped is "Degraded". So is a server with a database that has had no full vacuum for 1.5 billion transactions, because PostgreSQL stops writing at 2 billion.
- "Last vacuum" is only for the tables of the database that the plugin signs in to.
- When the server offers TLS, it is used. A certificate that nobody signed is accepted the first time and remembered.
- Without `pg_monitor`, slow queries, blocked queries and sizes are not complete.
- Signing in with a client certificate, Kerberos or LDAP on the server is not supported. Passwords are, in all three forms: SCRAM, MD5 and plain.

## Tested with

PostgreSQL 18.7 in a container on 2027-01-01: all three forms of passwords, TLS, a wrong password, a blocked query, a main server with a copy, a copy that lost its main server, and a server that is off. Overdue vacuum is tested with made-up answers. TimescaleDB and the others speak the same protocol and were not tried.

Sources: [protocol](https://www.postgresql.org/docs/current/protocol-message-formats.html), [statistics](https://www.postgresql.org/docs/current/monitoring-stats.html), [roles](https://www.postgresql.org/docs/current/predefined-roles.html).
