---
title: Run it on a VPS
description: One Node.js process in Docker, with local SQLite and a Docker volume for all persistent data. Put a reverse proxy in front for HTTPS.
---

::docs-deploy-buttons{host="vps"}
::

::docs-host-facts{host="vps"}
::

## Before you start {#need}

You need a server with Docker Compose and a domain pointing at it. SQLite, files, and KV stay on your server.

[Create a GitHub OAuth app](/docs/self-host#github) with callback `https://<your-domain>/api/auth/callback/github`. Generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`. Once Drop is running, [sign in as the first admin](/docs/self-host#github).

## Run Drop {#steps}

Paste this on the server. Fill the sign-in settings when the editor opens:

```sh
mkdir my-drop && cd my-drop
curl -fsSLO https://raw.githubusercontent.com/vite-hub/drop/main/compose.yaml
curl -fsSL https://raw.githubusercontent.com/vite-hub/drop/main/.env.example -o .env
${EDITOR:-nano} .env
docker compose up -d
```

Compose pulls **`ghcr.io/vite-hub/drop`**, Drop's published image for amd64 and arm64, and starts it. It binds port 3000 to localhost and keeps the SQLite database, files, and cleanup history in the `drop-data` volume. Drop applies pending migrations before it listens; if one fails, it doesn't start. `curl -s localhost:3000/api/health` answers with the version it runs.

| Tag | What it runs |
| --- | --- |
| `latest` | The newest release. Compose's default. |
| `0.1.0`, `0.1` | One release, or the newest patch of a minor version. Set `DROP_IMAGE_TAG=0.1` in `.env` to stay on it. |
| `main` | Every change merged into Drop, like drop.vitehub.dev. |
| `sha-<commit>` | One commit, by its first 7 characters. |

## Serve HTTPS {#proxy}

With [Caddy](https://caddyserver.com), add this to your Caddyfile and reload it:

```caddy
drop.example.com {
  header /f/* Cache-Control "private, no-store"
  reverse_proxy 127.0.0.1:3000 {
    header_up X-Forwarded-For {remote_host}
  }
}
```

Caddy forwards the host and HTTPS scheme and overwrites `X-Forwarded-For` with the connecting client's address. With nginx, use these settings in the location that proxies to Drop:

```nginx
proxy_pass http://127.0.0.1:3000;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $remote_addr;
client_max_body_size 41m;
```

Drop uses only `X-Forwarded-For` for authentication rate limits on a VPS. The proxy must overwrite it, and the backend must be accessible only through that proxy: keep Compose's localhost port binding, or bind a non-Docker server to `127.0.0.1` and block external access to port 3000. Never pass through a client-supplied IP header or use `$proxy_add_x_forwarded_for`. These recipes assume the proxy accepts client connections directly.

nginx's default body limit of 1m answers 413 to any upload over 1 MB; Drop takes files up to 25 MiB, phone shares up to 40 MiB, and app archives up to about 27 MiB. Keep the OAuth app's homepage and callback on that HTTPS domain.

To [give apps their own domain](/docs/self-host#content-origin), proxy a wildcard hostname (with a wildcard certificate) to the same port, with the same headers, and set `DROP_CONTENT_ORIGIN` to it, such as `https://*.drop-usercontent.example.com`, and `VITEHUB_SECRET` to the output of `openssl rand -base64 32`.

## Settings {#env}

::docs-env
---
extra:
  - ["DROP_IMAGE_TAG", "Optional image tag for Compose: latest by default, a release such as 0.1, or main."]
  - ["DROP_DATABASE", "Optional, when you build the image yourself: sqlite or d1. Existing D1 database ids keep the D1 driver."]
  - ["DROP_DATABASE_URL", "Runtime SQLite file: URL. Defaults to file:.data/database/drop.db. Keep it on the persistent volume."]
  - ["DROP_AUTH_PROXY", "Set true to reuse GitHub oauth2-proxy; requires a github-org:<org> entry in VITEHUB_MEMBERS."]
  - ["DROP_AUTH_PROXY_COOKIE", "Optional proxy cookie name to clear on logout. Secure, host-only, Path=/."]
  - ["DROP_CONTENT_ORIGIN", "Optional wildcard origin for apps and HTML docs, one subdomain per drop, proxied to the same port. Needs VITEHUB_SECRET."]
  - ["DROP_CONNECTIONS", "Optional JSON of the APIs that server apps may call once an admin approves them. See Let server apps reach your APIs."]
---
::

## Reuse GitHub oauth2-proxy {#auth-proxy}

**The proxy guards sign-in, and Drop guards the rest.** Put oauth2-proxy in front of `/signin/start` only. There it forwards the person's GitHub token, and Drop turns it into its own 30-day session. Every other path goes straight to Drop. Without a session it answers 401, except where a drop's share, a review token, an upload ticket or an MCP token lets the request in. Public links, MCP, uploads and [site review](/docs/sites) need no list of exempt paths, and an expired proxy cookie can't break a page that is already open. If the proxy used to keep the whole host private, check which drops have public links before you switch: those links now open without it.

Set `DROP_AUTH_PROXY=true` and `VITEHUB_MEMBERS=github-org:your-org`. Native GitHub client credentials are unnecessary in this mode. Set the same public callback URL in the GitHub OAuth app and in oauth2-proxy, replacing `drop.example.com` with your Drop hostname:

```sh
--provider=github --github-org=your-org --email-domain="*" --scope="user:email read:org"
--set-xauthrequest=true --pass-access-token=true --reverse-proxy=true
--redirect-url=https://drop.example.com/oauth2/callback
--cookie-name=__Host-drop-auth --cookie-secure=true
```

Set `DROP_AUTH_PROXY_COOKIE=__Host-drop-auth` so signing out of Drop clears it too. **Use another account** leaves the cookie to oauth2-proxy's `/oauth2/sign_out`, which needs it to end the proxy session. With nginx and oauth2-proxy on port 4180, add this `map` in nginx's `http` block. It keeps the full original sign-in URL for the internal fallback, but leaves the header unset for direct requests to `/oauth2/`, so their normal return targets still work.

```nginx
map $request_uri $drop_auth_return {
  default "";
  ~^/signin/start(\?|$) $request_uri;
}
```

Add these locations next to the [one that proxies to Drop](#proxy):

```nginx
location /oauth2/ {
  proxy_pass http://127.0.0.1:4180;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Auth-Request-Redirect $drop_auth_return;
}

location = /oauth2/auth {
  internal;
  proxy_pass http://127.0.0.1:4180;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_pass_request_body off;
  proxy_set_header Content-Length "";
}

location = /signin/start {
  auth_request /oauth2/auth;
  error_page 401 = /oauth2/sign_in;
  auth_request_set $token $upstream_http_x_auth_request_access_token;
  proxy_set_header X-Auth-Request-Access-Token $token;
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Forwarded-For $remote_addr;
}
```

Add `proxy_set_header X-Auth-Request-Access-Token "";` to the location that proxies to Drop, so only `/signin/start` carries the token.

With ingress-nginx, the same split takes three Ingresses for one host, since an Ingress reaches only Services in its own namespace. In Drop's namespace, one sends `/signin/start` (`pathType: Exact`) to Drop with the annotations below, and one sends `/` to Drop with none. In oauth2-proxy's namespace, the third sends `/oauth2` to oauth2-proxy.

```yaml
nginx.ingress.kubernetes.io/auth-url: http://oauth2-proxy.auth.svc.cluster.local:4180/oauth2/auth
nginx.ingress.kubernetes.io/auth-signin: https://$host/oauth2/start?rd=$escaped_request_uri
nginx.ingress.kubernetes.io/auth-response-headers: X-Auth-Request-Access-Token
```

**Drop reads the token only on `/signin/start`.** It drops `X-Auth-Request-Access-Token` from every other request without asking GitHub, since there a client could have sent it. On `/signin/start` the proxy overwrites it, so keep Drop reachable only through the proxy. Leave the `DROP_CONTENT_ORIGIN` hostname out of oauth2-proxy: it serves no drop content itself.

Drop checks membership again with the stored token every five minutes, and a failed check denies access. When a Drop session ends, Drop's sign-in goes through oauth2-proxy again.

If sign-in fails, check the response from `/signin/start`. A 401 means GitHub rejected the token. A 403 asking for organization access means the OAuth grant needs `read:org` or organization SSO authorization. A membership-required 403 means GitHub returned no active membership. A 503 means GitHub was unavailable, returned an invalid response, or rate-limited the request; retry later. The error's `data.code` tells these apart without including credentials.

The [ViteHub Console](/docs/self-host#github) calls `POST /_vitehub/rpc/<operation>` from its own server with a signature, and Drop refuses any call that its `VITEHUB_CONSOLE_KEY_<NAME>` doesn't verify. Forward the public `Host`, since the signature covers the URL. For admin access, use the same verified email for the Console and an active Drop admin account. Set page permissions for linked team members in **Console → Members → Comments**. **Read** includes every page thread and its path. **Full** also allows posting on the site. Pass `/_vitehub/site` through so members can sign in to the page tools. Comments on individual drops and hosted sites stay under Drop’s sharing rules.

If you self-host the Console too, upgrade it to a build that includes [ViteHub #7022](https://github.com/vite-hub/vitehub/pull/7022) before relying on **Off** or **Read**. Existing site sessions can keep their signed permissions for up to 12 hours. Reopen the site from the upgraded Console to refresh the session.

## Keep an existing D1 database {#d1}

The published image uses SQLite: the database is fixed when an image is built. To keep a D1 database, build the image from a checkout with `compose.build.yaml`, and keep the four Cloudflare settings from your existing deployment in `.env`:

```sh
git clone https://github.com/vite-hub/drop my-drop && cd my-drop
cp .env.example .env
${EDITOR:-nano} .env
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

For signed [ViteHub Console](/docs/self-host#github) calls, also set `VITEHUB_PUBLIC_URL=https://drop.example.com` in the container's runtime environment, or set `DROP_PUBLIC_URL=https://drop.example.com` in `.env` to compile the origin into a custom build. Drop runs the D1 migrations before it starts. To update, `git pull` and run the same command. Changing to SQLite needs a separate data migration.

## Updates and backups {#data}

```sh
docker compose pull
docker compose up -d
```

**Drop backs up its database before it migrates.** When a new image brings migrations, it copies the SQLite file to `.data/database/backups/` in the volume first, and keeps the three newest copies. Release notes say which versions migrate.

To go back, stop Drop, restore the copy from before the upgrade, set `DROP_IMAGE_TAG` in `.env` to the version you ran before, and start it:

```sh
docker compose stop
docker compose run --rm --no-deps --entrypoint sh drop -c \
  'cd .data/database && rm -f drop.db-wal drop.db-shm && cp backups/<file>.db drop.db'
docker compose up -d
```

Drop refuses a migration that would delete existing data, and stops with the statements in its log. Keep the previous tag until that release's notes say how to upgrade.

The copies cover the database only. For files and KV too, stop Drop and back up the whole volume. Pulling a new image keeps the volume; `docker compose down -v` deletes it.

Run one instance. Rate limits count in its memory. Code images are SVG, and an hourly timer deletes expired images.

## Run the image elsewhere {#image}

`ghcr.io/vite-hub/drop` runs on any container platform, such as Kubernetes, with the same settings as `.env`:

| | |
| --- | --- |
| Port | `3000`, or `PORT`. |
| Volume | `/app/.data`, persistent. The image runs as user 1000; on Kubernetes set `fsGroup: 1000`. |
| Instances | One. SQLite has one writer, so replace the old instance before starting the new one (Kubernetes `strategy: Recreate`). |
| Health | `GET /api/health` answers `{ ok, version, commit }` without a sign-in. It checks only the database, not KV or Blob. |
| Restarts | For the published SQLite image, point a liveness probe at `/api/health`, not just a readiness probe. Readiness takes a stuck instance out of traffic but does not restart it. Liveness restarts the container. |

For the published SQLite image on Kubernetes, give startup time for migrations, then restart after about a minute of failed liveness checks:

```yaml
startupProbe:
  httpGet: { path: /api/health, port: 3000 }
  periodSeconds: 10
  timeoutSeconds: 5
  failureThreshold: 12 # 2 min: Drop migrates before it listens
livenessProbe:
  httpGet: { path: /api/health, port: 3000 }
  periodSeconds: 10
  timeoutSeconds: 5
  failureThreshold: 6
```

Raise the startup limit if your database is large: a release that migrates copies the database first.

If you build the image with [D1](#d1), use `/api/health` for readiness and a database-independent HTTP check for startup and liveness. Restarting Drop won't fix a remote D1 outage.

To update, restart it on a moving tag such as `latest`, with the image pulled again (Kubernetes `imagePullPolicy: Always`), or change a pinned tag.
