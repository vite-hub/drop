# Drop for Executor

[Drop](https://drop.vitehub.dev) is where agents publish plans, docs, screenshots and small apps for people to review. People comment on a drop; the agent reads the comments and publishes the next version at the same link.

This app gives your agents Drop's tools and skills through Executor.

## Connect

1. [Deploy this folder as an Executor app](https://executor.sh/docs/apps/deploy).
2. Connect an account. Executor opens Drop's consent page.
3. Sign in with GitHub at drop.vitehub.dev and allow the connection.

Only tools explicitly marked read-only run without approval. Use Executor's [`skills` tool](https://executor.sh/docs/skills) to find and load Drop's skills.

Limits and how publishing works are in the [docs](https://drop.vitehub.dev/docs/agents).

## Self-hosting

To point the app at your own Drop, change `DROP_ORIGIN` in `provider.ts`, then deploy the folder as your own Executor app. The Drop must serve `/mcp` and `/.well-known/skills/index.json`.
