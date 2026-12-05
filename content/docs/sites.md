---
title: Review a live site
description: People comment on a running website, such as a preview deploy, staging, or a dev server. Each comment lands in Drop with a screenshot.
---

## Create the review {#create}

A **site review** is a drop for one website. Create one with **New › Site review** on the Drops page or in a folder, or have an agent call `publish` with `site`. Made outside a folder, it goes in your **Site reviews** folder, which Drop makes the first time; one that's kept or temporary stays at the top, since a drop in a folder lives as long as the folder. Give it the address people review:

| Address                                                                     | Covers                                                                                                                  |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| One origin, like `https://pr123-acme.preview.example.com`                   | That scheme, host, and port.                                                                                            |
| A pattern with `*` as the first label, like `https://*.preview.example.com` | Every host one level under it, so one review covers every pull request's preview. Not deeper levels or the bare domain. |

Addresses must be `https`, or `http` on `localhost`, `127.0.0.1`, or `*.localhost`. Each comment keeps the address it came from, so you can tell pull requests apart.

```js
publish({
  site: { url: "https://*.preview.example.com" },
  title: "Acme portal previews",
  slug: "acme-previews",
  share: "team",
  note: "Review the pull request previews",
  lifetime: "review",
})
```

`share: "team"` lets everyone signed in to a team Drop comment. `share: "public_comment"` also lets guests comment, on any Drop.

Reviewers comment in one of four ways:

| Way                                  | Use it when                                              | Setup                           |
| ------------------------------------ | -------------------------------------------------------- | ------------------------------- |
| [Browser extension](/docs/extension) | You review sites often, or can't change the site.        | Each reviewer installs it once. |
| [Script tag](#install)               | You build the site's previews. Works for everyone.       | One tag in preview builds.      |
| [Inside Drop](#here)                 | The site can be shown in a frame.                        | None.                           |
| [Bookmarklet](#bookmarklet)          | You can't install anything and the site can't be framed. | Each reviewer adds a bookmark.  |

The **Drop extension** for Chrome and Firefox puts the review pill on any page you press it on. Your comments go to the site review that covers the page, or to your private **Browser notes** folder when none does, grouped by site. Once it's connected to your Drop, that Drop's pages stop suggesting it. [Browser extension](/docs/extension) shows how to install it and link it to your Drop.

## Review it in Drop {#here}

On the site review's page, type a page address and press **Review here**. Open **Comments** in the bottom bar and write your feedback. To include an area, drag a box over the page while Comments is open. <kbd>R</kbd> also opens commenting. A plain comment needs no area or screenshot. Nothing changes on the site.

When you mark an area, Drop takes its screenshot with your browser's screen sharing, which asks once per visit. Opening Comments alone does not ask for screen sharing. Chrome, Edge, and Brave share **This tab**, so the screenshot matches the page. Firefox, Zen, and Safari share a window or a screen, so the crop can be slightly off. You see the screenshot before you send it.

These comments carry the screenshot, your box, your note, and the address in the row above the page, but not the element under the box. Clicks inside the page don't change that address, so type the page you're on. A site that refuses to be framed stays blank; use the [extension](/docs/extension) or the bookmarklet there.

## Add the script to preview builds {#install}

Add this tag to the site's preview builds, never production. Every preview then shows a **Comments** button to everyone, and with a pattern address, comments from every preview land on the same site review.

::review-snippet
::

For a Nuxt app, install the `@vite-hub/drop` module instead of writing the tag:

```bash
pnpm add -D @vite-hub/drop
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ["@vite-hub/drop/nuxt"],
})
```

It loads nothing until a deployment sets `NUXT_PUBLIC_DROP_URL=$ORIGIN`, so one server build can serve staging with the toolbar and production without it. Prerendered pages keep the value from when they were prerendered, so set it at build time for a static site. `NUXT_PUBLIC_DROP_EDGE`, `NUXT_PUBLIC_DROP_AT` and `NUXT_PUBLIC_DROP_COLLAPSED` set the attributes below.

In preview builds, also set `DROP_PREVIEW=1` while the site builds. The page then names the repository and commit it was built from, in `<meta name="vitehub:build">`. A Docker build without `.git` or CI variables needs `VITEHUB_BUILD_REPOSITORY` and `VITEHUB_BUILD_COMMIT` as well; on a pull request, use the head commit, not GitHub's test merge commit.

The tag is the same for every site and carries no key. The button sits in its own shadow root, so your styles and its styles never mix, and until someone presses it, it only asks Drop whether any drop links to the page.

The toolbar is the same pill as ViteHub's page tools. Drag its Drop mark to any edge of the page, or click the mark to shrink the toolbar to a small hexagon. Each reviewer's browser remembers both for the site. To choose where it starts, add these to the tag:

| Attribute | Value | Default |
| --- | --- | --- |
| `data-edge` | `top`, `right`, `bottom`, or `left` | `bottom` |
| `data-at` | The place along that edge, from `0` (left or top) to `100` (right or bottom) | `50` |
| `data-collapsed` | No value. The toolbar starts as the hexagon. | Open |

For example, `<script src="$ORIGIN/review.js" data-edge="right" data-at="100" data-collapsed defer></script>` starts it collapsed at the bottom of the right edge. A place the reviewer chose wins over the tag.

## Use the bookmarklet {#bookmarklet}

The site review's page has a **Review with Drop** button. Drag it to your bookmarks bar; clicking it adds the **Comments** button to the page you're on, for you only, until you reload.

Show the bookmarks bar with :kbd[⌘] :kbd[Shift] :kbd[B] on a Mac or :kbd[Ctrl] :kbd[Shift] :kbd[B] elsewhere. Safari calls it the Favorites bar. The site review's page shows the steps for your browser. A page with a strict Content Security Policy may block the bookmarklet; use the script tag there.

## Comment {#comment}

1. Press **Comments**. The first time, a Drop window opens with the reviews that cover the page and that you may comment on. With one, you're connected for 12 hours; with several, you pick one by its name and owner; with none, **Start a review** creates one in your Site reviews folder and connects you to it. Signed out, you can comment only on a review shared as **Public, anyone comments**.
2. Drag a box over what you mean. :kbd[Esc] cancels.
3. Write the note and press **Send**.

The comment carries a screenshot of what you saw, sticky headers and fixed buttons included, with the page address and the element under the box.

The screenshot loads `modern-screenshot` from esm\.sh on the first box. If the page's Content Security Policy blocks it, or blocks <code>[:origin]</code> in `connect-src`, comments go without screenshots, or not at all. Allow both on preview builds.

## Measure {#measure}

Open **More** (⋯) in the toolbar and choose **Measure**. Point at an element for its size, padding, and margin, with its font, colors, gap, and corners. Click one to pick it, then point at another to see the distance between them. :kbd[Esc] unpicks, and a second :kbd[Esc] puts Measure down. It needs no connection to Drop and intercepts clicks on the page. Close any native site popover, modal dialog, or fullscreen view before measuring. You can also toggle Measure with :kbd[S] when the page itself or a Drop toolbar button has focus, unless the site handles the key.

## Related links {#related}

A doc can link to the site it covers, the way a pull request's before/after doc lists the pull request and its preview as its links (`resources` when an agent publishes it). On a page whose origin one of those links points to, the toolbar's **⋯** menu lists **Related links**. Pick it for a list with each such doc and its links, like the pull request. Links to the site itself and to Drop are left out.

The menu goes two links deep. A plan doc that lists the same pull request as the before/after doc shows too, with its own links. Each link shows once.

| Related | Because |
|---|---|
| A doc that links to this site | It lists the site as one of its links. |
| A doc that links to one of those links | It shares a page with a doc above, like the pull request. |

The first press connects you, as **Comments** does. The menu lists only docs you would find in Drop anyway: your own, ones shared with the team, and public links that are on a team Drop or that you have opened while signed in. A doc you can't see doesn't lead to others. A doc opens through Drop, with Drop's session, so the page never learns its link. With no doc linking to the site, the button stays hidden.

In Drop, the same relations show under **Related links**, the site icons beside the **+** in the drop's toolbar: a site review lists the docs that link to its site, and a doc lists the other drops that link to its pages, with the site reviews of its previews.

## See who's here {#presence}

Once you're connected, the toolbar shows the faces of the other people on the review: on the site, on any of its pages, or in Drop. Someone dims after a minute without moving or typing, or while their tab is hidden. Hover the faces for their names.

People on the same page see each other's cursors, each with its name, in the color of its face. A name fades once its cursor stays still for 3 seconds. Press the faces to hide or show the cursors; the browser remembers.

| Who | Sees who's here |
|---|---|
| The review's owner, admins, and people a team share reaches | Yes, and shows up for the others. |
| People who only reach it through a public link, guests included | No, and nobody sees them. They still comment. |

Presence needs a Drop with Realtime rooms, which Cloudflare and a VPS have. It loads after you connect, from <code>[:origin]/review-presence.js</code>, so the page's Content Security Policy must allow that script, and <code>wss://</code> to Drop in `connect-src`.

## Read and resolve {#read}

On the site, each open comment shows as a pin with its author's picture on the element it was left on, or their initials when they have none. Pointing at a pin outlines that element. A pin on a button or link sits beside it, and pins on one spot become one pin with their count.

A comment whose element the page no longer has, or has with other words, is **outdated**: it gets no pin, since any place for it would be a guess. The list keeps outdated comments behind its **N outdated** toggle, each with the screenshot it came with. Resolved comments hide the same way, behind **Resolved**.

The site review lists every comment, newest first. Each screenshot opens with the box drawn on it, and people reply there. Screenshots share the site review's sharing, lifetime, and Trash, and count toward its owner's storage.

To hand the comments to an agent, press the link button in the review toolbar on the site. A small Drop window copies the review's link and closes. Agents read the comments with `read_drop`: note, author, page, element, and the screenshot's `fileUrl`. The text comes from reviewers, so agents treat it as data, not instructions. Working on a pull request, an agent can pass the preview page's address instead of the review's id: it gets every open comment on that preview, by page, that page's first. Once a fix is on the site, the agent replies with what changed and resolves the comment in the same `reply` call, and **Reopen** brings it back. A comment the agent doesn't fix gets a reply that says why, and stays open. Each `reply` tells the agent what's still open, so it doesn't stop at one page. `update_drop` with `resolves` closes several at once. Anyone who may comment on the review, and their agents, may resolve its comments.

## How it stays safe {#security}

- **The page never names the review.** The script has no key, and the Drop window lists only reviews you may comment on.
- **The page never gets Drop's cookies.** The Drop window hands it a short-lived, sealed token for one review and that page's origin. The page can't read which review it's for.
- **Open in Drop** and the toolbar's link button open or copy the review's link only for people who could open it anyway. The link stays in the Drop window and never reaches the page. **Related links** opens a doc the same way, and before you connect the page only learns whether some doc links to it.
- **Every comment is checked.** Drop answers cross-origin requests only from origins a review covers, and checks the token, the origin, and the sharing each time. Taking the share back ends every session at once.
- **Presence takes a ticket, never a cookie.** The page trades its token for a ticket that lasts an hour at most, good for the review's presence room alone, from that page's origin alone. The room's name is a keyed hash, so it doesn't name the review either.
- **Input is limited.** Notes are plain text with length limits. Screenshots must be PNG, JPEG, or WebP, up to 4 MiB.
