<p align="center">
  <a href="https://drop.vitehub.dev" target="_blank">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./public/logo-dark.svg">
      <source media="(prefers-color-scheme: light)" srcset="./public/logo-light.svg">
      <img alt="Drop" src="./public/logo-light.svg" width="220" height="84" style="max-width: 100%;">
    </picture>
  </a>
</p>

<p align="center">Review what your agent makes. Your agent publishes its plan, page, or app to Drop over MCP and sends you a link; you comment on the exact spot, and it publishes the next version.</p>

<p align="center">
  <img alt="The Billing migration plan with comments pinned to a sentence and to two new prices; Sam Rivera's thread is open with Ana Costa's reply, and notes from Lea Novak and Ben Okafor sit in the margin" src="https://drop.vitehub.dev/shots/comments.png" width="1280" height="800" style="max-width: 100%; height: auto;">
</p>

<p align="center">
  <a href="https://drop.vitehub.dev">Website</a> ·
  <a href="https://vitehub.dev">ViteHub</a> ·
  <a href="https://vitehub.dev/docs/">ViteHub docs</a> ·
  <a href="https://github.com/vite-hub/drop">Source</a>
</p>

[![license](https://comark-ui.onmax.me/badge.svg?label=license&value=BUSL-1.1)](https://github.com/vite-hub/drop/blob/main/LICENSE)
[![docs](https://comark-ui.onmax.me/badge.svg?label=docs&value=drop.vitehub.dev)](https://drop.vitehub.dev)
[![skills](https://comark-ui.onmax.me/badge.svg?label=skills&value=vite-hub/drop)](#install-the-skills)

## How it works

1. **Your agent drops its work** over MCP: a Markdown plan, an HTML page, or a small static app. It signs in through your browser once; there are no API keys.
2. **Share the link.** On drop.vitehub.dev and team hosts, anyone with the link can read a new top-level drop by default. Choose **Team** for internal work or **Restricted** to limit access to you, admins and invitees.
3. **People review it** full screen and comment on the exact spot, or edit a Markdown doc together, live.
4. **The agent reads the open comments** and drops the next version.

Reviewers comment on running websites too, such as a pull request's preview, through a script tag or the [browser extension](https://drop.vitehub.dev/docs/extension). Each note lands in Drop with a screenshot.

![A pricing page from a pull request preview with two notes pinned to it; one is open with Ben Okafor's comment and Ana Costa's reply](https://drop.vitehub.dev/shots/site.png)

Doc versions stay in history, so you can compare v2 with v1 and see what the agent changed after your comments.

![A doc's v2 compared with v1: one line added under Rollout and one rewritten under Risks, above the activity list of comments and versions](https://drop.vitehub.dev/shots/activity.png)

## Use it

1. Sign in at [drop.vitehub.dev](https://drop.vitehub.dev) with GitHub.
2. Add Drop's MCP server to your agent:

   ```sh
   claude mcp add --transport http --scope user drop https://drop.vitehub.dev/mcp
   ```

   The first time it connects, Drop opens in your browser so you can sign in. [The agents page](https://drop.vitehub.dev/agents) has the setup for Codex, Cursor, VS Code, and other clients, and `npx add-mcp https://drop.vitehub.dev/mcp` works for most.
3. Ask your agent to drop a plan. It answers with the review link.

## Install the plugin

The Drop plugin adds the MCP server and every skill below in one step. In Claude Code:

```sh
claude plugin marketplace add vite-hub/drop
claude plugin install drop@drop
```

Before using Drop tools, open `/mcp` in Claude Code, select the Drop plugin server, and authenticate in your browser.

In Codex:

```sh
codex plugin marketplace add vite-hub/drop
codex plugin add drop@drop
codex mcp login drop
```

Finish signing in through the browser before using Drop tools. The plugin connects to drop.vitehub.dev; for a Drop you host, add its `/mcp` as step 2 above says.

## Install the skills

**data-explorer** turns a CSV, a JSON export or an API into one interactive dashboard page: findings, charts and tables behind tabs, with a filter sidebar. It needs no Drop account, and it's MIT.

```sh
npx skills add vite-hub/drop --skill data-explorer
```

To pick from all of Drop's skills, leave out `--skill`; the [skills CLI](https://github.com/vercel-labs/skills) asks which skills and which agents:

```sh
npx skills add vite-hub/drop
```

The other skills publish to Drop, so add the MCP server first. Clients that load skills over MCP already get them from the server.

A Drop also serves its skills to the CLI, leaving out any its admin switched off:

```sh
npx skills add https://drop.vitehub.dev
```

## Host your own

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fvite-hub%2Fdrop) [![Deploy to Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvite-hub%2Fdrop&env=GITHUB_CLIENT_ID%2CGITHUB_CLIENT_SECRET%2CBETTER_AUTH_SECRET%2CVITEHUB_ADMINS%2CCLOUDFLARE_ACCOUNT_ID%2CCLOUDFLARE_API_TOKEN%2CCLOUDFLARE_D1_DATABASE_ID%2CCLOUDFLARE_D1_DATABASE_NAME&envDescription=GitHub+sign-in%2C+first+admin%2C+Cloudflare+D1%2C+and+a+private+Blob+store.+See+the+Drop+guide+for+each+value.&envLink=https%3A%2F%2Fdrop.vitehub.dev%2Fdocs%2Fself-host%2Fvercel&stores=%5B%7B%22type%22%3A%22blob%22%7D%5D) [![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https%3A%2F%2Fgithub.com%2Fvite-hub%2Fdrop) [![Deploy on Deno](https://deno.com/button)](https://console.deno.com/new?clone=https%3A%2F%2Fgithub.com%2Fvite-hub%2Fdrop) [Run on a VPS](https://drop.vitehub.dev/docs/self-host/vps#steps)

Cloudflare creates the database and storage for you. On a VPS or any container platform, run the published image, `ghcr.io/vite-hub/drop`, with Docker Compose. Every host needs a GitHub OAuth app with `<origin>/api/auth/callback/github` as its callback. The [self-hosting docs](https://drop.vitehub.dev/docs/self-host) walk through each host and cover every setting, abuse handling, lifetimes, quotas, and logs.

## Develop

```sh
pnpm install
pnpm db:migrate   # once, and after schema changes
pnpm dev          # http://localhost:3000, sign in at /?signin=1
```

To regenerate the Drop marketing screenshots and social card:

```sh
pnpm exec playwright install chromium
VITEHUB_HOST=node DROP_DATABASE=sqlite pnpm build
pnpm shots
```

`pnpm shots` starts that production build on a free loopback port, enables demo sign-in and team mode for the fixture only, and removes its temporary SQLite database and storage at the end. You don't need a running Drop or OAuth credentials. Failed capture images are saved in `.cache/shots/`.

Built with [ViteHub](https://vitehub.dev) (auth, database, blob), [Comark](https://github.com/comarkdown/comark), [Shiki](https://shiki.style), [nitro-mcp-toolkit](https://github.com/nuxt-modules/mcp-toolkit), and [evlog](https://www.evlog.dev).

The hand mark is [Twemoji](https://github.com/twitter/twemoji) via [Iconify](https://iconify.design/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The `prototype` skill follows the loop of Matt Pocock's [prototype skill](https://github.com/mattpocock/skills/blob/main/skills/engineering/prototype/SKILL.md) (MIT).

## License

Drop's code is public under the [Business Source License 1.1](LICENSE). Running it is free for one or two people, and trying it out is free at any size. A team of 3 or more needs a license, $9 per member a month: see [Pricing](https://drop.vitehub.dev/pricing) or write to hello@onmax.me. Each version becomes Apache-2.0 four years after it's published.

Drop was Apache-2.0 up to commit `832a57a`, and that code stays Apache-2.0. Files that carry their own license, such as the ported Brainless components, keep it.
