# Drop for Executor

[Drop](https://drop.vitehub.dev) is where your agents publish plans, docs, small apps and site reviews for people to check. Reviewers comment on the exact spot: a sentence, a point in an image, or an element on a running website such as a pull request's preview. Your agent reads the open comments and publishes the next version at the same link, and Drop keeps each doc version so you can compare them.

The Drop browser extension for Chrome and Firefox lets you leave the same comments on any page you visit, PDFs included.

This app connects Executor to Drop's tools and skills.

## Connect

1. Install [`@vitehub.dev/drop`](https://executor.sh/explore/vitehub.dev/drop) from Explore.
2. Connect an account. Executor opens Drop's consent page.
3. Sign in with GitHub at drop.vitehub.dev and allow the connection.

Only tools marked read-only run without approval. Load Drop's skills with Executor's [`skills` tool](https://executor.sh/docs/skills). Read the [agent docs](https://drop.vitehub.dev/docs/agents) for limits and publishing details.

## Self-hosting

Change `DROP_ORIGIN` in `provider.ts` and deploy this folder [from source with the CLI](https://executor.sh/docs/apps/add#4-from-source-with-the-cli). The Drop must serve `/mcp` and `/.well-known/skills/index.json`.
