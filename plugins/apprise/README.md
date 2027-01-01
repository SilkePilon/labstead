# Apprise

Sends alerts through an [Apprise API](https://github.com/caronc/apprise-api) server to every service that is set up there. Useful for services that have no plugin here.

## Connect

Save the addresses of the services in the *Configuration Manager* of Apprise and enter the name of that configuration. A tag limits the messages to some of them.

## Messages

- The type is `failure` for an outage, `warning`, and `success` when it is over.
- When one of the services fails, Apprise reports an error and the site sends the message again. Services that had it already then get it twice. Use one configuration for each service to prevent that.

## Tested

With Apprise API 2.5.0 in a container, 1 January 2027. `test/live.test.ts` does it again when `APPRISE_URL` and `APPRISE_HOST` are set.
