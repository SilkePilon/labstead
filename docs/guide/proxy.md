# Behind a proxy

A proxy gives the site a name and HTTPS. Passkeys and push messages only work with HTTPS.

Use an own name, such as `labstead.home.example`. A path such as `home.example/labstead` does not work.

For a proxy in Docker, use [proxy.yaml](../../deploy/compose/proxy.yaml). It opens no port and joins the network `proxy`. Change that name when the network of the proxy has another one, and change `LABSTEAD_URL`.

## Traefik

Use [traefik.yaml](../../deploy/compose/traefik.yaml). It has the labels. Change the name in the rule, `LABSTEAD_URL`, and the entry point when it is not called `websecure`.

## Caddy

```
labstead.home.example {
  reverse_proxy labstead:7456
}
```

## Nginx Proxy Manager

Add a proxy host:

| Field | Value |
|---|---|
| Scheme | `http` |
| Forward hostname | `labstead` |
| Forward port | `7456` |
| Websockets Support | On. Without it, terminals do not work |

Choose a certificate on the **SSL** tab and turn on **Force SSL**.

## Nginx

```nginx
location / {
  proxy_pass http://labstead:7456;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_buffering off;
  proxy_read_timeout 1h;
}
```

## Cloudflare Tunnel

1. Put `cloudflared` in the same Docker network as Labstead.
2. Add a public hostname to the tunnel with the service `http://labstead:7456`.

The site is then on the internet. Use a passkey or a [sign-in provider](access.md#sign-in-provider), or put [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/) in front.

## After a change of name

- The first visit on a new public name shows **Allow address** after signing in. Somebody with "Manage access" confirms it once.
- A passkey only works on the name it was made for. Sign in with a password or a [login code](access.md#getting-back-in) and add a new one.

## Trusted proxies

Labstead believes the address and the HTTPS of a visitor only when the proxy has a private address. `LABSTEAD_PROXIES` changes that, for example `10.0.5.2` for only that one, or `none`.
