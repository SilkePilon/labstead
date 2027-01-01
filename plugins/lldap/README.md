# LLDAP

Shows if LLDAP runs, and how many users and groups it has.

## Connect

| Field | Value |
|---|---|
| Address | The address of the web page, for example `http://192.0.2.10:17170`. Not the LDAP port |
| User name, password | Of a user in the group `lldap_strict_readonly` |

**What this user can do:** read users and groups. It cannot read or change passwords.

The password of the administrator works too, but it can change everything. So the site does not read it from the container.

## What it reads

Every 10 minutes, one request for the users and groups. Only ids are asked for, no names, email addresses or photos.

## Good to know

LLDAP keeps no log of sign-ins and has no two-step login. These come from the service in front of it, such as Authelia or authentik. When both are connected, the same users are not added up.

## Tested with

LLDAP from the image `stable` in a container on 2027-01-01, with a user in `lldap_strict_readonly`. A wrong password and a user without rights are tested with made-up answers.

Sources: [schema](https://github.com/lldap/lldap/blob/main/schema.graphql), [groups with rights](https://github.com/lldap/lldap#recommended-architecture).
