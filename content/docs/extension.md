---
title: Browser extension
description: Drop's extension for Chrome and Firefox puts the review toolbar on any website. Comments go to a review of that site, or to your own private notes.
---

## What it does {#what}

The **Drop extension** puts Drop's review toolbar on any website you open. Click something on the page, write a note and press **Send** to save it with a screenshot. To close the box without sending, click outside it or press :kbd[Esc].

The toolbar starts with **Comments**. Open **More** (⋯) for **Share**, **Marker**, **Measure** and the other tools. Choose **Copy comments** to copy the text of unanswered comments across pages in the current review or private notes, with page paths and replies. Paste it into any agent and edit it before sending. **More** → **Copy prompt** copies a link for agents with Drop access.

Choose **More** → **Customize pill…** to put **Copy prompt** on the bar. **Aa** shows or hides its label. If the review belongs to a folder, check **Folder navigation** to show your position and the previous and next buttons.

To change the shortcuts for **Comments** (:kbd[C]) or **Measure** (:kbd[S]), open **More** → **Customize pill…**, click the shortcut and press a letter, with or without :kbd[Shift]. Press :kbd[Backspace] to clear it. Drop remembers your choices for this site in this browser.

## Install {#install}

| Browser | Where to get it |
| --- | --- |
| Chrome | [Chrome Web Store](https://chromewebstore.google.com/detail/odjfncmfkicfogfdjhpoccoadbmpfhdc) |
| Firefox 128 or newer | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/vitehub-drop/) |

On the **welcome page**, press **Get started** to connect your account. For a team or self-hosted server, press **Choose a Drop** first. Once connected, press **Done** or open **Try an example page**. You can also skip connecting until you send your first comment.

To leave your first comment, open a page and click **Drop** next to the address bar. If you haven't pinned it, look in the Extensions menu. Choose **Add comment** in the popup or **Comments** at the bottom of the page, click what you want to comment on, write your comment and press **Send**. To comment on the whole page instead, type in the box that opens above the bottom edge without clicking the page.

To comment on a chart's tooltip or a menu that opens on hover, keep the pointer over it, press :kbd[C] and click. It stays open while you write, and the screenshot shows it.

## Capture a design {#capture}

You can capture any web page the browser lets Drop read, including an existing Drop. Saving creates a new private Drop and leaves the original unchanged. Press **Drop** next to the address bar and open **Capture as design**. **Capture current screen** saves only what you see. You can leave comments without making a copy. Stay signed in to the same Drop account in your browser and the extension.

On an HTML or app Drop, **Capture current screen** copies the displayed design without the viewer toolbar or comments. Allow access to the design’s site if asked. To capture another state, change the design and add another screen before saving.

On other sites, change **Follow links** from **Current screen** and press **Capture linked pages**. Allow site access if asked. **All pages** follows links until Drop finds nothing new or reaches 100 pages. Choose one to four levels to stay close to the page you start on. With two levels, if Home links to People and People links to a profile, Drop captures all three. **Current screen** keeps just the page you see.

Links inside closed menus count too. In a Vue or Nuxt app, **All pages** also visits the pages in its router that no link on screen leads to. Drop takes turns between sections, so a long list of people or posts doesn't crowd out the rest of the app.

Drop opens up to two background tabs at a time and closes them after reading each page. It follows links and buttons with an explicit destination on the same origin, skipping pages assigned to another Drop. It visits each path once, using the first address it finds. For example, `/people?team=a` and `/people?team=b` count as one page. A route after `#/` counts as a path. If a page redirects, Drop keeps the page it ends on. It skips common sign-out and action links and never clicks controls or submits forms. Pages load with your signed-in session, so only capture sites you trust.

A floating panel lists captured screens on the original page. Closing the panel keeps the capture running. Press **Drop** next to the address bar and choose **Show progress** to reopen it.

Choose **Stop exploring** in the Drop menu to stop following links and keep the screens so far. To add a menu, a view that uses the same path or a slow page after its data arrives, open it in your original tab and choose **Add this screen**. Check the screen list and destination, then choose **Save private drop**. **Discard** or closing the original tab clears the draft.

Open the copy and follow links between captured pages, or pick a screen in the bottom corner. The HTML has one template per screen, so you can edit the source later. Saving another capture creates a separate drop.

The copy looks like the page did when you captured it. It keeps the text, styles, fonts, icons and original images, and the state of the page: open dialogs and menus, scroll positions and the values you see in fields. It leaves out password, one-time-code and card fields, scripts and the content of frames nested inside the page or design. It includes personal data and content below the fold. The copy has no live connection to the app.

Drop scrolls the page once while it reads it, so sections that appear or change as you scroll do the same in the copy. A 3D scene flashes for a moment and is kept as one still picture.

Some files come from other sites, and the browser may not let Drop read them. The Drop menu then shows how many are missing. Choose **Get missing files** to allow access to those sites and download the files.

Automatic capture stops at 100 pages. A copy holds up to 4 MiB. Before it goes over, Drop compresses its largest images, then leaves out the pages that don’t fit. The Drop menu says which pages it left out.

## Connect your account {#connect}

Press **Connect** on the welcome page, in the toolbar button's window, or in the extension's settings. You need two permissions to save comments as yourself.

1. **Site access.** Your browser asks to let the extension reach your Drop's address. Choose **Allow**. If the welcome page says **Site access granted**, you already have this permission.
2. **Account access.** In the Drop window, sign in if asked and choose **Allow** to let the extension read and save comments.

If you decline either request or close the window, press **Connect** again. Drop asks only for the permission you still need.

If you remove browser access to your Drop's address, choose **Restore site access** from the toolbar button or Settings. You don't need to disconnect your account.

The extension never sees your password. It gets a sign-in that only works for saving and reading comments, not for the rest of your Drop. Without connecting, you can still measure, draw and write a comment. If you connect from the toolbar button or a draft, Drop takes you back to your page. Your draft stays there until you press **Send** again. Until you connect, your Drop's pages keep suggesting the extension, because it only tells a Drop it's installed once it's connected there.

## Use your own Drop {#own-drop}

The extension uses **drop.vitehub.dev** unless you pick another Drop. If your team runs its own, choose **A team or self-hosted Drop** on the welcome page or **Add another Drop** in Settings. Paste its address or a Drop link and press **Check**. If your browser asks for site access, choose **Allow**. If you decline, press **Check** again to retry.

| What the check says | What it means |
| --- | --- |
| Found *name* at *address* | It's a Drop. Press **Continue** or **Add Drop**. |
| That address answered, but it isn't a Drop. | Check the address for typos. |
| That Drop lives at another address. | Your Drop moved. The page offers its real address. |
| This Drop needs an update before the extension works. | Ask whoever runs it to update Drop. |
| Couldn't reach that address. | The address is wrong, or the Drop is down. |

Addresses must start with `https://`. Only a Drop on your own computer (`localhost`) may use `http://`. Press **Connect** next to each Drop you want to use. You can stay signed in to all of them.

**Behind a sign-in proxy.** Comment requests send no cookies, so a proxy that guards the whole host, rather than only `/signin/start` as in [Reuse GitHub oauth2-proxy](/docs/self-host/vps#auth-proxy), must let these paths through to Drop. Drop still checks the extension's token wherever it reads or saves comments.

| Path | Used for |
| --- | --- |
| `/.well-known/oauth-authorization-server` | Finding where to connect |
| `/api/auth/oauth2/register`, `/api/auth/oauth2/token`, `/api/auth/oauth2/revoke` | Connecting and disconnecting |
| `/api/review/` and everything under it | Comments, notes and the site list |
| `/_vitehub/realtime/presence/` and everything under it | Seeing who else is on a reviewed site |

The consent page at `/oauth` and `/api/auth/oauth2/authorize` open in a browser window with the person's cookies, so they stay behind the proxy. Saving an HTML copy also uses your Drop session cookies for `/api/me` and `/api/files/private`.

## The hand and the toolbar {#toolbar}

The **hand** is Drop's mark on a page. It opens the **toolbar**, the bar of tools at the bottom of the page. You open Drop on a page in three ways:

| Way | How |
| --- | --- |
| Toolbar button | Press Drop next to the address bar. A small window shows the site, your account, and an option to keep Drop on that site. |
| Keyboard | Press :kbd[Alt] :kbd[Shift] :kbd[D] (:kbd[Option] on a Mac). Press it again to close the toolbar. |
| Right-click | Choose **Comment with Drop** on the page. |

In Chrome, pin the button so it stays next to the address bar: click the puzzle piece, then the pin next to Drop. To change the shortcut, open your browser's extension shortcuts page.

In Chrome, the toolbar comes back as you move between pages of the same site, and it also works on web PDFs. Firefox forgets the press when the page changes, so press Drop again, or turn on **On this site**. On a Drop or a site with Drop's [review script](/docs/sites#install) or ViteHub comments, **Add comment** opens the page's own comment tools when available. The extension stays off the browser's built-in pages.

### Where the hand shows {#hand}

By default, Drop opens when you press it. To have the hand appear automatically on one site, open that site, press **Drop**, turn on **On this site** and allow access to that site. If you decline, you can still open Drop by hand. To try again, reopen **Drop** and turn on **On this site**.

For all sites, open **Settings**, choose **On every page** and press **Save**. Your browser asks for access to every site. Drop loads comments only where you have notes or a review. Elsewhere it tells your Drop nothing about the site until you send a comment or save a copy. Press the hand or Drop's button to open the tools.

In Settings, **Saved sites** lists the sites where the hand appears automatically. You can remove a site there or turn off **On this site** when you visit it.

## Where comments go {#comments}

### Choose a Drop for a site or page

To send work comments to your team and keep your personal Drop as the default:

1. In **Settings**, choose **Add another Drop**, check your team's address, press **Add Drop** and **Connect**.
2. Open your work site and press **Drop** next to the address bar. Choose your team's Drop under **This site**. For an exception, choose a different Drop under **This page**.
3. Check the address at the bottom of the window. It shows where comments on this page go.

You can also add, change or remove rules in **Settings** under **Where comments go**. The first matching rule wins, in this order.

1. An exact page, such as `tickets.example.org/42`. The path includes a trailing slash if present. A rule for `tickets.example.org/` covers only the homepage. Rules ignore query strings and fragments.
2. An exact site, such as `tickets.example.org`, including its port if specified.
3. A pattern like `*.example.org`. It matches one level of subdomains, such as `tickets.example.org` and `docs.example.org`.
4. Your default Drop. Choose **Make default** to change it.

Rules are local to this browser. They don't turn on the hand or grant access to any site. If the chosen Drop is disconnected, reconnect it to send a comment. Your other Drops won't receive it.

If you switch Drops while writing, return to the original page and Drop in the same tab to recover the draft and its attachments. Replies stay with their original thread. Reloading or closing the page clears these drafts.

### Who can see a comment

Within the chosen Drop, comments go to a [site review](/docs/sites) you can comment on. Everyone with access to that review can see them. If no review is available, comments go to your private notes.

If you chose where to send comments in an earlier version, Drop keeps using that choice while it's available.

**Browser notes** is a private folder in your Drop that holds your notes. Drop creates it when you save your first private note, with one notes drop per origin (scheme, host, and port). Comments work on HTTPS and on local HTTP addresses like `localhost`. On other HTTP pages you can still measure and highlight. Notes are kept until you delete them and don't count against your kept drops. Open them in Drop like any other drop.

## Permissions {#permissions}

Every permission that reaches websites is optional. The extension asks for no site at install, and your browser asks you before Drop can touch one.

| Permission | What Drop uses it for |
| --- | --- |
| **Access to the current tab** (`activeTab`) | Put the toolbar on the page you're on, only after you press Drop, the shortcut, or **Comment with Drop**. It also takes the screenshot for a comment, reads screens during a capture, and photographs drawings the page won't hand over, such as 3D scenes. |
| **Scripting** (`scripting`) | Add the toolbar and read the rendered page and its files during a capture. |
| **Storage** (`storage`) | Remember your Drop's address, your sign-in, and your settings in this browser. Hold unsaved captures for the session. |
| **Identity** (`identity`) | Open the sign-in window for your Drop when you connect. |
| **Context menus** (`contextMenus`) | Add **Comment with Drop** when you right-click a page. |
| **Your Drop's address** (optional) | Talk to your Drop. Asked for when you pick or connect a Drop. |
| **One site** (optional) | Show the hand when you turn on **On this site**, or read background tabs during automatic capture. Also asked for each site that **Get missing files** needs, and given back afterwards. |
| **Every site** (optional) | Show the hand on every page. Asked for when you turn on **On every page**. |

When you turn on **On every page**, your browser warns that Drop can "read and change all your data on all websites". Browsers say that about every extension that shows something on pages. Capturing pages still requires a separate action under **Capture as design**.

## What's sent, and when {#data}

The extension talks only to Drops you choose. It sends comments, screenshots and saved HTML copies to the Drop selected for that page.

| You | The extension sends to your Drop |
| --- | --- |
| Install it, or browse without pressing Drop | Nothing. |
| Press Drop on a site, once connected | A request for the list of sites where you have notes or reviews. It names no site. |
| Browse with **On this site** or **On every page** on, once connected | The same list, at most every five minutes as pages open. It names no site. |
| Open Drop on a site that has your notes or a review | That site's address, to find where comments go. |
| Capture one or more screens | No capture data. The draft stays in the browser session. Automatic capture visits linked pages on the original site. |
| Press **Get missing files** | Nothing. The extension downloads the files from the sites you allow, which see an ordinary request for them. |
| Press **Save private drop** | A check of your signed-in account, then the HTML file named after the site, with your account email. |
| Press **Send** | Your comment or reply: the text, any images you attach, the page's address, a description of the element you picked, where you clicked, a screenshot (with a second copy that has your box drawn on it), the window size and your browser's user agent. On a site with no notes and no review, this creates your notes for that site. |
| Open Drop on a page of a site you've commented on | A request for that page's comments, to show them on the page. |
| Comment on a shared review | Your face and cursor for the others on the review, as on a [live site](/docs/sites#presence). Notes have no one else to show. |

The **screenshot** captures the visible page when you mark something. Drop leaves its toolbar and other comments out. Click the preview above your note to see the full screenshot and draw on it. Choose **Done** to keep your marks or **Cancel** to return to the note without them. The screenshot leaves your browser when you press **Send**.

If the browser hasn't granted screenshot access, press Drop in the browser toolbar, then choose **Retry screenshot** in the same draft. You can also choose **Send without screenshot**.

## Beta {#beta}

The **beta** gets new versions before the stores do. It updates more often and may break. Beta versions have four numbers, like `0.2.0.14`, and the extension's settings say "You're on the beta".

| Browser | How to get the beta |
| --- | --- |
| Firefox | Use **Install the signed Firefox beta** in the notes for the `extension-beta` release on [GitHub](https://github.com/vite-hub/drop/releases/tag/extension-beta). It updates itself. |
| Chrome | A separate **Drop Beta** item in the Chrome Web Store, coming later. |

To leave the beta, remove it and install Drop from your browser's store. Your notes stay in your Drop.

## Disconnect {#disconnect}

To disconnect a browser, open the extension's settings and press **Disconnect** next to the Drop you want to disconnect. The extension forgets that sign-in and asks the Drop to cancel it. Rules for that Drop stay in place until you change or remove them.

To cut off a browser you no longer have, open **Agents** in Drop. The extension shows up there as **Browser extension**. Press **Disconnect**, and it can't read or save comments from that moment.

Removing the extension from your browser deletes what it kept there. Your notes and comments stay in your Drop until you delete them.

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
