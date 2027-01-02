---
title: Browser extension
description: Add Drop's review toolbar to any website in Chrome or Firefox to comment on site reviews, save private notes, or capture page designs.
---

## What it does {#what}

The **Drop extension** adds Drop's review toolbar to any website. Click an element, write a note, and press **Send** to save it with a screenshot (:kbd[Esc] or click outside to cancel).

The bar starts with **Comments**. Open **More** (⋯) for **Share**, **Marker**, **Measure**, **Copy comments** (plain text of unanswered comments across pages for any agent), **Copy prompt** (link for MCP-connected agents), and **Customize pill…** (pin **Copy prompt**, toggle labels with **Aa**, enable **Folder navigation**, or rebind **Comments** :kbd[C] and **Measure** :kbd[S] per site; press :kbd[Backspace] to clear).

## Install {#install}

| Browser | Where to get it |
| --- | --- |
| Chrome | [Chrome Web Store](https://chromewebstore.google.com/detail/odjfncmfkicfogfdjhpoccoadbmpfhdc) |
| Firefox 128 or newer | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/vitehub-drop/) |

1. On the **welcome page**, click **Get started** (or **Choose a Drop** first for a team or self-hosted server), then **Done** or **Try an example page**. You can also connect on your first comment.
2. Open any page, click **Drop** next to the address bar (or in the Extensions menu), and choose **Add comment** or **Comments**.
3. Click an element (or skip straight to the whole-page box at the bottom), write your note, and click **Send**.

To comment on hover tooltips or menus, keep the pointer over them, press :kbd[C], and click so they stay open for the screenshot.

## Capture a design {#capture}

Save a static HTML copy of any readable web page (including another Drop) as a new private Drop without changing the original. Stay signed in to the same Drop account in your browser and the extension.

1. Click **Drop** next to the address bar → **Capture as design**.
2. Click **Capture current screen** for the visible page only, or change **Follow links** (1–4 levels, or **All pages** up to 100 pages) and click **Capture linked pages**, allowing site access if prompted.
3. Click **Stop exploring** anytime to keep screens captured so far, or navigate to extra states (menus, slow views) and click **Add this screen**.
4. Review the screen list and destination, then click **Save private drop** (**Discard** or closing the original tab clears the draft).

Closing the floating progress panel keeps capture running; reopen it via **Drop** → **Show progress**.

- **What gets captured:** text, styles, fonts, icons, images, open dialogs/menus, scroll positions, scroll-triggered sections (via one scroll pass), 3D scenes (as a still image), visible field values, personal data, and content below the fold. Excludes password, one-time-code, and card fields, scripts, and nested iframes. On HTML/app Drops, **Capture current screen** strips the viewer toolbar and comments.
- **How link crawling works:** opens up to two background tabs at a time using your signed-in session (only capture sites you trust). Follows same-origin links/buttons (including closed menus and Vue/Nuxt router paths in **All pages**), balances sections, deduplicates by path (query strings count as one page; `#/` routes count as paths), follows redirects, and skips other Drops, sign-out/action links, and form submissions.
- **Missing files & limits:** if cross-origin assets are blocked, click **Get missing files** to allow temporary access and fetch them. Stops at 100 pages and 4 MiB (compressing large images first, then dropping overflow pages and listing them).
- **Viewing copies:** links work between captured screens, or switch screens in the bottom corner. Each screen is its own HTML template for later editing; copies have no live app connection.

## Connect your account {#connect}

Click **Connect** on the welcome page, popup, or Settings and grant two permissions:

1. **Site access:** click **Allow** when the browser asks to reach your Drop (skipped if already **Site access granted**).
2. **Account access:** sign in if prompted and click **Allow** so the extension can read and save comments.

If you cancel either step, click **Connect** again to resume where you left off. If browser site access is later removed, choose **Restore site access** in the popup or Settings without disconnecting.

The extension never sees your password and receives a comment-only token. Without connecting, you can still measure, draw, and draft a comment (connecting returns you to your page with the draft intact). Drop pages stop suggesting the extension once connected.

## Use your own Drop {#own-drop}

Default is **drop.vitehub.dev**. For a team or self-hosted server, choose **A team or self-hosted Drop** on the welcome page or **Add another Drop** in Settings, paste its `https://` address (only `localhost` allows `http://`), click **Check**, allow site access, and click **Connect**. You can stay connected to multiple Drops.

| What the check says | What it means |
| --- | --- |
| Found *name* at *address* | Valid Drop. Click **Continue** or **Add Drop**. |
| That address answered, but it isn't a Drop. | Check the URL for typos. |
| That Drop lives at another address. | Drop moved; use the suggested address. |
| This Drop needs an update before the extension works. | Ask the operator to update Drop. |
| Couldn't reach that address. | Wrong address or Drop is down. |

**Behind a sign-in proxy:** comment requests send no cookies. If a proxy guards the whole host instead of only `/signin/start` ([Reuse GitHub oauth2-proxy](/docs/self-host/vps#auth-proxy)), exempt these paths (Drop still checks tokens on each):

| Path | Used for |
| --- | --- |
| `/.well-known/oauth-authorization-server` | OAuth discovery |
| `/api/auth/oauth2/register`, `/api/auth/oauth2/token`, `/api/auth/oauth2/revoke` | Connect and disconnect |
| `/api/review/` and everything under it | Comments, notes, and site list |
| `/_vitehub/realtime/presence/` and everything under it | Presence on reviewed sites |

Keep `/oauth`, `/api/auth/oauth2/authorize`, `/api/me`, and `/api/files/private` behind the proxy (they use browser session cookies).

## The hand and the toolbar {#toolbar}

The **hand** is Drop's page mark and opens the bottom **toolbar**. Open Drop in three ways:

| Way | How |
| --- | --- |
| Toolbar button | Click Drop next to the address bar (in Chrome, pin it from the puzzle menu). |
| Keyboard | Press :kbd[Alt] :kbd[Shift] :kbd[D] (:kbd[Option] on Mac) to toggle. Customize in browser extension shortcuts. |
| Right-click | Choose **Comment with Drop**. |

In Chrome, the toolbar persists across pages on the same site and works on web PDFs. In Firefox, click Drop again on navigation or enable **On this site**. On Drop or sites with the [review script](/docs/sites#install) or ViteHub comments, **Add comment** uses the page's built-in tools. Disabled on built-in browser pages.

### Where the hand shows {#hand}

By default, Drop opens only on demand:

- **One site:** click **Drop** on the site, toggle **On this site**, and allow access. Manage or remove saved sites under **Saved sites** in Settings.
- **Every site:** open **Settings** → **On every page** → **Save**, and allow access. Drop loads comments only on sites with notes or reviews; elsewhere it tells your Drop nothing about the site until you send a comment or save a copy.

## Where comments go {#comments}

### Choose a Drop for a site or page

1. In **Settings**, add and **Connect** your team Drop.
2. On your work site, click **Drop** and select the Drop under **This site** (or **This page** for an exception).
3. Verify the target address shown at the bottom of the popup.

Or manage rules in **Settings → Where comments go**. First match wins:

1. Exact page (`tickets.example.org/42`; trailing slash matters; `tickets.example.org/` matches homepage only; ignores query and fragment).
2. Exact site (`tickets.example.org`, including port if set).
3. Single-level subdomain wildcard (`*.example.org`).
4. Default Drop (change via **Make default**).

Rules stay local to this browser and grant no site access. If the matched Drop is disconnected, reconnect it (comments won't fall back to another Drop). Switching Drops mid-draft keeps the draft if you switch back on the same page/tab without reloading; replies always stay on their original thread.

### Who can see a comment

Comments go to any accessible [site review](/docs/sites) on the chosen Drop (visible to everyone on that review), or otherwise to your private **Browser notes** folder (one drop per origin, created on first note, never expires, does not count against kept drops). Earlier per-site choices remain active while available. Comments work on HTTPS and local HTTP (`localhost`); other HTTP pages support Measure and Highlight only.

## Permissions {#permissions}

All website permissions are optional; the extension requests no site access on install.

| Permission | What Drop uses it for |
| --- | --- |
| **Access to the current tab** (`activeTab`) | Inject the toolbar after you invoke Drop, capture comment screenshots, read capture screens, and photograph canvases like 3D scenes. |
| **Scripting** (`scripting`) | Render the toolbar and read page DOM/assets during capture. |
| **Storage** (`storage`) | Store Drop URLs, tokens, settings, and unsaved capture sessions locally. |
| **Identity** (`identity`) | Open the OAuth sign-in window. |
| **Context menus** (`contextMenus`) | Add **Comment with Drop** to the right-click menu. |
| **Your Drop's address** (optional) | Communicate with each Drop you add. |
| **One site** (optional) | Show the hand for **On this site**, read background tabs during capture, or fetch assets for **Get missing files** (revoked afterward). |
| **Every site** (optional) | Show the hand when **On every page** is enabled. |

Enabling **On every page** shows the standard browser warning ("read and change all your data on all websites"). Page capture still requires explicitly running **Capture as design**.

## What's sent, and when {#data}

The extension communicates only with Drops you configure.

| You | The extension sends to your Drop |
| --- | --- |
| Install or browse without invoking Drop | Nothing. |
| Click Drop once connected | Request for your list of sites with notes or reviews (names no site). |
| Browse with **On this site** or **On every page** | Same list, at most every 5 minutes (names no site). |
| Open Drop on a site with notes or a review | That site's address, to locate its review or notes. |
| Capture screens | Nothing sent to Drop (stays in session storage; automatic capture visits same-origin links). |
| Click **Get missing files** | Nothing to Drop; fetches assets directly from allowed sites. |
| Click **Save private drop** | Account check, then the HTML copy named after the site with your account email. |
| Click **Send** | Comment or reply text, attachments, page URL, element details, click position, screenshot + marked copy, viewport size, and user agent (creates site notes if none exist). |
| Open Drop on a previously commented site | Request for that page's comments. |
| Comment on a shared review | Your avatar and live cursor to other reviewers ([live site presence](/docs/sites#presence)). |

Click the screenshot preview above your note to annotate it (**Done** keeps marks, **Cancel** discards). Screenshots exclude Drop's toolbar and leave your browser only when you click **Send**. If screenshot permission was missing, click Drop in the browser toolbar and choose **Retry screenshot** or **Send without screenshot**.

## Beta {#beta}

Beta builds ship early, update often, and may break. Versions have four numbers (like `0.2.0.14`) and Settings shows "You're on the beta".

| Browser | How to get the beta |
| --- | --- |
| Firefox | Click **Install the signed Firefox beta** in the `extension-beta` release on [GitHub](https://github.com/vite-hub/drop/releases/tag/extension-beta). Self-updating. |
| Chrome | Separate **Drop Beta** Chrome Web Store listing, coming later. |

To leave the beta, uninstall it and install from your browser's store; your notes stay in Drop.

## Disconnect {#disconnect}

In extension Settings, click **Disconnect** next to a Drop to clear and revoke its sign-in (routing rules stay until removed). To revoke a lost browser, open **Agents** in Drop and click **Disconnect** next to **Browser extension**.

Uninstalling the extension clears local browser state; notes and comments stay in Drop until deleted.

## Privacy {#privacy}

This section is the privacy policy of the Drop browser extension.

**Who gets your data.** The extension sends page data only to the Drop selected for that page. It uses drop.vitehub.dev by default. You can connect other Drops and set rules for sites and pages. Whoever runs that Drop holds what you send, under that Drop's [terms](/terms). The extension sends nothing anywhere else: it has no analytics, no ads, and no tracking. Its makers run drop.vitehub.dev, so they hold your data only if that is your Drop.

**What it sends, and when.** Nothing on a site until you press Drop there or turn on **On this site** or **On every page**. With them on, it sends only what [What's sent, and when](#data) lists. On a site where you have no notes and no review, Drop learns the site's address when you send a comment there or save an HTML copy.

**What it's for.** Drop saves your private HTML copies and shows your comments to you and anyone on the review. The extension doesn't sell your data, use it for ads, or pass it to anyone but the Drop you connect. Its use of your data follows the Chrome Web Store User Data Policy, including the Limited Use requirements.

**HTML copies.** Drop copies only the current screen by default. **Capture linked pages** visits other pages on the same site in background tabs using your signed-in session. It keeps page addresses, rendered content and the files the pages use in browser session storage until you save, discard or close the original tab. This can include private text, images and the values you see in fields, except password, one-time-code and card fields. If files from other sites are missing, **Get missing files** asks for access to those sites, downloads the files and gives the access back. Only **Save private drop** sends the copy, the site hostname and your account email to your selected Drop. It uses your browser's signed-in Drop session.

**Screenshots.** A screenshot is taken only when you mark something for a comment, and leaves your browser only when you press **Send**. During a capture, Drop also photographs drawings the page won't hand over, such as 3D scenes. It keeps only the drawing, as part of the copy. It shows the visible part of the tab, without Drop's toolbar.

**What it keeps in your browser.** The extension keeps each Drop's address, sign-in tokens, account name and email. It also keeps your toolbar settings, site and page rules, and any site choices saved by earlier versions. Until you close the browser, it keeps the list of sites where you have notes or reviews. The extension never sees your password, and your sign-in never reaches the websites you visit.

**Your notes.** Notes are private to you in your Drop's Browser notes folder. A review's comments and replies are seen, with your name, by the people that review is shared with. They also see your face and cursor while you have the toolbar open there.

**Your control.** Every site permission is optional and can be taken back in the extension's settings or your browser's. [Disconnect](#disconnect) the extension in its settings, or on Drop's Agents page. Delete notes, comments and HTML copies in Drop.

**Questions.** Contact whoever runs your Drop through its [contact page](/abuse), or open an issue at [github.com/vite-hub/drop](https://github.com/vite-hub/drop/issues).
