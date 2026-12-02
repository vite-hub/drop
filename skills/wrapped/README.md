# wrapped

An agent skill that turns a year of numbers from many sources, such as GitHub, product analytics, a CRM or a support inbox, into a Wrapped: a story of bold full-screen slides, one number each, where one block of each slide carries into the next, and that ends on a share card. Every number on it comes from a ledger that says where it was read and how, and the build rejects copy with a number the ledger doesn't hold. The page is one HTML file that makes no network requests.

```sh
npx skills add vite-hub/drop --skill wrapped
```

The [skills CLI](https://github.com/vercel-labs/skills) asks which agents to install it for. Then ask your agent for a Wrapped of your team's year.

It needs no account. To share the Wrapped as a link, publish it to [Drop](https://drop.vitehub.dev); a rebuild on fresh data becomes the next version at the same link.

[SKILL.md](SKILL.md) is what the agent reads. MIT licensed; the default fonts in `assets/fonts.css` are under the SIL Open Font License, in [assets/fonts-LICENSE.txt](assets/fonts-LICENSE.txt).
