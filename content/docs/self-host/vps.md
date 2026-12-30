---
title: Run it on a VPS
description: Single Node.js container with local SQLite and a Docker volume behind your HTTPS reverse proxy.
---

::docs-deploy-buttons{host="vps"}
::

::docs-host-facts{host="vps"}
::

## Before you start {#need}

- A server with Docker Compose and a domain pointing to it (SQLite, files, and KV stay on disk).
- A [GitHub OAuth app](/docs/self-host#github) with callback `https://<your-domain>/api/auth/callback/github`, and `BETTER_AUTH_SECRET` from `openssl rand -base64 32`.

## Run Drop {#steps}

Run on the server and fill in `.env` when the editor opens:

```sh
mkdir my-drop && cd my-drop
curl -fsSLO https://raw.githubusercontent.com/vite-hub/drop/main/compose.yaml
curl -fsSL https://raw.githubusercontent.com/vite-hub/drop/main/.env.example -o .env
${EDITOR:-nano} .env
docker compose up -d
```

Compose pulls **`ghcr.io/vite-hub/drop`** (amd64/arm64), binds port 3000 to localhost, stores SQLite, files, and cleanup history in the `drop-data` volume, and applies migrations before listening (failing startup if one fails). Verify with `curl -s localhost:3000/api/health`, then [sign in as the first admin](/docs/self-host#github).

| Tag | What it runs |
| --- | --- |
| `latest` | Latest release (Compose default). |
| `0.1.0`, `0.1` | Exact release or latest patch of a minor (`DROP_IMAGE_TAG=0.1` in `.env`). |
| `main` | Latest `main` build, same as drop.vitehub.dev. |
| `sha-<commit>` | Specific commit (first 7 characters). |

## Serve HTTPS {#proxy}

**Caddy** (add to Caddyfile and reload):

```caddy
drop.example.com {
  header /f/* Cache-Control "private, no-store"
  reverse_proxy 127.0.0.1:3000 {
    header_up X-Forwarded-For {remote_host}
  }
}
```

**nginx** (in the Drop `location`; default `1m` body limit rejects uploads with 413, while Drop accepts 25 MiB files, 40 MiB phone shares, and ~27 MiB app archives):

```nginx
proxy_pass http://127.0.0.1:3000;
proxy_set_header Host $host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-For $remote_addr;
client_max_body_size 41m;
```

Auth rate limits read only `X-Forwarded-For`. The proxy must overwrite it (never forward a client IP header or use `$proxy_add_x_forwarded_for`), and port 3000 must stay bound to `127.0.0.1` behind the proxy. These recipes assume the proxy accepts client connections directly. Keep the GitHub OAuth app homepage and callback on your HTTPS domain.

To [give apps their own domain](/docs/self-host#content-origin), proxy a wildcard hostname with a wildcard TLS cert to port 3000 using the same headers, and set `DROP_CONTENT_ORIGIN` (such as `https://*.drop-usercontent.example.com`) plus `VITEHUB_SECRET` (`openssl rand -base64 32`).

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

Put oauth2-proxy in front of `/signin/start` only, where it forwards the GitHub token and Drop creates its own 30-day session. Every other path goes straight to Drop (returning 401 without a session, share, review token, upload ticket, or MCP token), so public links, MCP, uploads, and [site review](/docs/sites) need no exemptions and expired proxy cookies never interrupt open pages. If the proxy previously guarded the whole host, audit public links before switching.

1. Set `DROP_AUTH_PROXY=true`, `VITEHUB_MEMBERS=github-org:your-org`, and `DROP_AUTH_PROXY_COOKIE=__Host-drop-auth` (clears the proxy cookie on logout while letting **Use another account** hand it to `/oauth2/sign_out`). Native GitHub OAuth credentials are not needed.
2. Match the callback URL in the GitHub OAuth app and oauth2-proxy (replace `drop.example.com`):

```sh
--provider=github --github-org=your-org --email-domain="*" --scope="user:email read:org"
--set-xauthrequest=true --pass-access-token=true --reverse-proxy=true
--redirect-url=https://drop.example.com/oauth2/callback
--cookie-name=__Host-drop-auth --cookie-secure=true
```

3. With nginx + oauth2-proxy on port 4180, add this `map` to `http` (preserves the return URL for `/signin/start` without breaking direct `/oauth2/` requests):

```nginx
map $request_uri $drop_auth_return {
  default "";
  ~^/signin/start(\?|$) $request_uri;
}
```

4. Add these locations beside your [Drop proxy location](#proxy), and add `proxy_set_header X-Auth-Request-Access-Token "";` to the main Drop location so only `/signin/start` carries the token:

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

For ingress-nginx, use three Ingresses on the same host: `/signin/start` (`pathType: Exact`) to Drop with the annotations below, `/` to Drop without them, and `/oauth2` to oauth2-proxy in its namespace:

```yaml
nginx.ingress.kubernetes.io/auth-url: http://oauth2-proxy.auth.svc.cluster.local:4180/oauth2/auth
nginx.ingress.kubernetes.io/auth-signin: https://$host/oauth2/start?rd=$escaped_request_uri
nginx.ingress.kubernetes.io/auth-response-headers: X-Auth-Request-Access-Token
```

Drop ignores `X-Auth-Request-Access-Token` on every path except `/signin/start`, where the proxy overwrites it. Keep Drop reachable only through the proxy, and exclude `DROP_CONTENT_ORIGIN` from oauth2-proxy. Drop rechecks org membership every 5 minutes and revokes access on failure.

If sign-in fails, check the HTTP status and error `data.code` from `/signin/start`: `401` means GitHub rejected the token; `403` means missing `read:org`, org SSO, or active membership (`data.code` holds names such as `GITHUB_ORG_ACCESS_REQUIRED` for the exact cause without credentials); `503` means GitHub was unavailable, returned an unreadable response, or rate-limited the request (retry later).

For [ViteHub Console](/docs/self-host#github): forward the public `Host` for signed `POST /_vitehub/rpc/<operation>` calls (verified by `VITEHUB_CONSOLE_KEY_<NAME>`), pass `/_vitehub/site` through, use the same verified email for Console and an active Drop admin, and configure team page permissions in **Console → Members → Comments** (**Read** shows all page threads/paths; **Full** allows posting; drop/site threads keep Drop's sharing rules). Upgrade a self-hosted Console to include [ViteHub #7022](https://github.com/vite-hub/vitehub/pull/7022) before relying on **Off** or **Read** (existing site sessions last up to 12 hours; reopen from Console to refresh).

## Keep an existing D1 database {#d1}

The published image builds for SQLite. To stay on D1, build from source with `compose.build.yaml` and keep your four Cloudflare D1 settings in `.env`:

```sh
git clone https://github.com/vite-hub/drop my-drop && cd my-drop
cp .env.example .env
${EDITOR:-nano} .env
docker compose -f compose.yaml -f compose.build.yaml up -d --build
```

For signed [ViteHub Console](/docs/self-host#github) calls, set `VITEHUB_PUBLIC_URL=https://drop.example.com` at runtime or `DROP_PUBLIC_URL=https://drop.example.com` in `.env` at build time. Drop runs D1 migrations on startup. Update via `git pull` and re-run the same command. Moving from D1 to SQLite requires a separate data migration.

## Updates and backups {#data}

```sh
docker compose pull
docker compose up -d
```

Before migrating, Drop backs up SQLite to `.data/database/backups/` and keeps the 3 newest copies (see release notes for migrating versions). Destructive migrations halt startup with the blocked SQL in the log; keep the previous tag until release notes cover the upgrade.

To roll back, set `DROP_IMAGE_TAG` in `.env` to the previous version and restore the backup:

```sh
docker compose stop
docker compose run --rm --no-deps --entrypoint sh drop -c \
  'cd .data/database && rm -f drop.db-wal drop.db-shm && cp backups/<file>.db drop.db'
docker compose up -d
```

Backups cover only the database; stop Drop and back up the full volume for files and KV. `docker compose pull` keeps the volume; `docker compose down -v` deletes it.

Run one instance only (in-memory rate limits, SVG code images, hourly cleanup timer).

## Run the image elsewhere {#image}

Run `ghcr.io/vite-hub/drop` on Kubernetes or any container platform with the same `.env` variables:

| | |
| --- | --- |
| Port | `3000`, or `PORT`. |
| Volume | Persistent `/app/.data` (runs as UID 1000; set `fsGroup: 1000` on Kubernetes). |
| Instances | One for SQLite (`strategy: Recreate` so only one writer runs). |
| Health | `GET /api/health` returns `{ ok, version, commit }` without sign-in (checks database only, not KV or Blob). |
| Restarts | Point a liveness probe (not just readiness) at `/api/health` for SQLite so a stuck container restarts. |

Kubernetes probes for SQLite (raise `failureThreshold` on `startupProbe` for large databases that copy before migrating):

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

With a custom [D1](#d1) build, use `/api/health` for readiness and a database-independent HTTP check for startup/liveness (restarting Drop won't fix a remote D1 outage). Update by restarting with `imagePullPolicy: Always` on a moving tag (`latest`) or bumping a pinned tag.
