---
title: Browser extension
description: Drop's extension for Chrome and Firefox puts the review toolbar on any website. Comments go to a review of that site, or to your own private notes.
---

## What it does {#what}

The **Drop extension** puts Drop's review toolbar on any website you open, even one you don't run. Click something on the page and write a note about it. Drop saves the note in your Drop with a screenshot, so you can find it and share it later.

It's the same toolbar people get on a [live site review](/docs/sites), with **Comments** and **Copy prompt** on the bar, and **Marker**, **Measure**, **Hide pins**, **All comments**, **Copy link**, and **Open in Drop** under **More** (⋯). Anyone can use it on any page with no site script required. Pressing **Copy prompt** in the extension copies the prompt for open threads directly to your clipboard in one click.

::docs-figure{name="extension/wiki-comment"}
::

## Install {#install}

| Browser | Where to get it |
| --- | --- |
| Chrome | [Chrome Web Store](https://chromewebstore.google.com/detail/odjfncmfkicfogfdjhpoccoadbmpfhdc) |
| Firefox 128 or newer | [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/vitehub-drop/) |

Installing opens a **welcome page** that walks you through five steps: what Drop does, which Drop you use, connecting your account, where the hand shows, and trying it on sample pages (a Wikipedia article, a GitHub README, and an arXiv PDF in Chrome). You can skip connecting and do it later from the toolbar button.

The extension asks for no website when you install it. Your browser asks you each time Drop needs a new site, and you can say no. See [Permissions](#permissions).

## Connect your account {#connect}

**Connecting** links the extension to your account on your Drop, so your comments are saved as you. Press **Connect** on the welcome page, in the toolbar button's window, or in the extension's settings.

1. Your browser asks to let Drop talk to your Drop's address. Choose **Allow**.
2. A small Drop window asks whether this browser may save notes to your account. Sign in if you need to, then choose **Allow**.

The extension never sees your password. It gets a sign-in that only works for saving and reading comments, not for the rest of your Drop. Without connecting, you can still measure, draw and write a comment; Drop asks you to connect when you press **Send**, and keeps what you wrote. Until you connect, your Drop's pages keep suggesting the extension, because it only tells a Drop it's installed once it's connected there.

## Use your own Drop {#own-drop}

The extension uses **drop.vitehub.dev** unless you pick another Drop. If your team runs its own, choose **My own Drop** on the welcome page or under **Your Drop** in the extension's settings, type its address, and press **Check**. Your browser asks to let Drop talk to that address.

| What the check says | What it means |
| --- | --- |
| Found *name* at *address* | It's a Drop. Press **Continue** or **Use this Drop**. |
| That address answered, but it isn't a Drop. | Check the address for typos. |
| That Drop lives at another address. | Your Drop moved. The page offers its real address. |
| This Drop needs an update before the extension works. | Ask whoever runs it to update Drop. |
| Couldn't reach that address. | The address is wrong, or the Drop is down. |

Addresses must start with `https://`. Only a Drop on your own computer (`localhost`) may use `http://`. Changing your Drop disconnects this browser, so connect again afterwards.

**Behind a sign-in proxy.** The extension sends no cookies, so a proxy that guards the whole host, rather than only `/signin/start` as in [Reuse GitHub oauth2-proxy](/docs/self-host/vps#auth-proxy), must let these paths through to Drop. Drop still checks the extension's token wherever it reads or saves comments.

| Path | Used for |
| --- | --- |
| `/.well-known/oauth-authorization-server` | Finding where to connect |
| `/api/auth/oauth2/register`, `/api/auth/oauth2/token`, `/api/auth/oauth2/revoke` | Connecting and disconnecting |
| `/api/review/` and everything under it | Comments, notes and the site list |
| `/_vitehub/realtime/presence/` and everything under it | Seeing who else is on a reviewed site |

The consent page at `/oauth` and `/api/auth/oauth2/authorize` open in a browser window with the person's cookies, so they stay behind the proxy.

## The hand and the toolbar {#toolbar}

The **hand** is Drop's mark on a page. It opens the **toolbar**, the bar of tools at the bottom of the page. You open Drop on a page in three ways:

| Way | How |
| --- | --- |
| Toolbar button | Press Drop next to the address bar. A small window shows the site, your account, and two switches. |
| Keyboard | Press :kbd[Alt] :kbd[Shift] :kbd[D] (:kbd[Option] on a Mac). Press it again to close the toolbar. |
| Right-click | Choose **Comment with Drop** on the page. |

In Chrome, pin the button so it stays next to the address bar: click the puzzle piece, then the pin next to Drop. To change the shortcut, open your browser's extension shortcuts page.

In Chrome, the toolbar comes back as you move between pages of the same site, and it also works on web PDFs. Firefox forgets the press when the page changes, so press Drop again, or turn on **On this site**. Drop stays off your Drop's own pages, pages that already have their own comments, and the browser's built-in pages. On a site that already loads Drop's [review script](/docs/sites#install), the extension takes over, so you see one toolbar.

### Where the hand shows {#hand}

By default, Drop only shows up when you press it. Two switches in the toolbar button's window change that:

| Switch | What it does | Your browser asks for |
| --- | --- | --- |
| **On this site** | The hand comes back every time you open this site. | This one site. |
| **On every page** | The hand waits in the corner of every site. Drop loads comments only where you have notes or a review; elsewhere it tells your Drop nothing about the site until you send a comment. The hand starts folded; press it, or Drop's button, to open the tools. | Every site. |

Turn a switch off and the extension gives that permission back. Settings lists the sites where Drop stays, and you can remove any of them.

## Where comments go {#comments}

When a site has a review, the tab below the comment box shows where your comment will go. Select the tab to switch destinations without losing your text, screenshot, or attachments.

| Place | When |
| --- | --- |
| **A review of the site** | A [site review](/docs/sites) you can comment on is selected first. The box shows its title and who has access. |
| **Private notes** | A lock beside the site name means only you can see the note. If no review covers the site, the tab stays hidden. Hover over the send arrow to check the site. |

You can also switch in **More** (⋯) → **All comments**. The extension remembers your choice for that site.

**Browser notes** is a private folder in your Drop that holds your notes. Drop creates it when you save your first private note, with one notes drop per origin (scheme, host, and port). Comments work on HTTPS and on local HTTP addresses like `localhost`. On other HTTP pages you can still measure and highlight. Notes are kept until you delete them and don't count against your kept drops. Open them in Drop like any other drop.

## Permissions {#permissions}

Every permission that reaches websites is optional. The extension asks for no site at install, and your browser asks you before Drop can touch one.

| Permission | What Drop uses it for |
| --- | --- |
| **Access to the current tab** (`activeTab`) | Put the toolbar on the page you're on, only after you press Drop, the shortcut, or **Comment with Drop**. It also takes the screenshot for a comment. |
| **Scripting** (`scripting`) | Add the toolbar to that page. |
| **Storage** (`storage`) | Remember your Drop's address, your sign-in, and your settings in this browser. |
| **Identity** (`identity`) | Open the sign-in window for your Drop when you connect. |
| **Context menus** (`contextMenus`) | Add **Comment with Drop** when you right-click a page. |
| **Your Drop's address** (optional) | Talk to your Drop. Asked for when you pick or connect a Drop. |
| **One site** (optional) | Show the hand on that site every time. Asked for when you turn on **On this site**. |
| **Every site** (optional) | Show the hand on every page. Asked for when you turn on **On every page**. |

When you turn on **On every page**, your browser warns that Drop can "read and change all your data on all websites". Browsers say that about every extension that shows something on pages. Drop only draws the hand and your comments.

## What's sent, and when {#data}

The extension talks only to the Drop you connect it to, and only after you act.

| You | The extension sends to your Drop |
| --- | --- |
| Install it, or browse without pressing Drop | Nothing. |
| Press Drop on a site, once connected | A request for the list of sites where you have notes or reviews. It names no site. |
| Browse with **On this site** or **On every page** on, once connected | The same list, at most every five minutes as pages open. It names no site. |
| Open Drop on a site that has your notes or a review | That site's address, to find where comments go. |
| Press **Send** | Your comment or reply: the text, any images you attach, the page's address, a description of the element you picked, where you clicked, and a screenshot. On a site with no notes and no review, this is when your Drop learns the site's address and makes your notes for it. |
| Open Drop on a page of a site you've commented on | A request for that page's comments, to show them on the page. |
| Comment on a shared review | Your face and cursor for the others on the review, as on a [live site](/docs/sites#presence). Notes have no one else to show. |

The **screenshot** is of the part of the page you see, without Drop's toolbar. It's taken when you mark something and sent only when you press **Send**. If the browser hasn't granted screenshot access, press Drop in the browser toolbar, then choose **Retry screenshot** in the same draft. You can also choose **Send without screenshot**.

## Beta {#beta}

The **beta** gets new versions before the stores do. It updates more often and may break. Beta versions have four numbers, like `0.2.0.14`, and the extension's settings say "You're on the beta".

| Browser | How to get the beta |
| --- | --- |
| Firefox | Use **Install the signed Firefox beta** in the notes for the `extension-beta` release on [GitHub](https://github.com/vite-hub/drop/releases/tag/extension-beta). It updates itself. |
| Chrome | A separate **Drop Beta** item in the Chrome Web Store, coming later. |

To leave the beta, remove it and install Drop from your browser's store. Your notes stay in your Drop.

## Disconnect {#disconnect}

To disconnect a browser, open the extension's settings and press **Disconnect** under **Account**. The extension forgets your sign-in and asks your Drop to cancel it.

To cut off a browser you no longer have, open **Agents** in Drop. The extension shows up there as **Browser extension**. Press **Disconnect**, and it can't read or save comments from that moment.

Removing the extension from your browser deletes what it kept there. Your notes and comments stay in your Drop until you delete them.

## Privacy {#privacy}

This section is the privacy policy of the Drop browser extension.

**Who gets your data.** The extension sends data only to the Drop you connect it to: drop.vitehub.dev, unless you choose another. Whoever runs that Drop holds what you send, under that Drop's [terms](/terms). The extension sends nothing anywhere else: it has no analytics, no ads, and no tracking. Its makers run drop.vitehub.dev, so they hold your data only if that is your Drop.

**What it sends, and when.** Nothing on a site until you press Drop there or turn on **On this site** or **On every page**. With them on, it sends only what [What's sent, and when](#data) lists. On a site where you have no notes and no review, Drop learns the site's address only when you send a comment there.

**What it's for.** Everything the extension sends is used to save your comments and show them to you and, on a review, to the people it's shared with. The extension doesn't sell your data, use it for ads, or pass it to anyone but the Drop you connect. Its use of your data follows the Chrome Web Store User Data Policy, including the Limited Use requirements.

**Screenshots.** A screenshot is taken only when you mark something for a comment, and leaves your browser only when you press **Send**. It shows the visible part of the tab, without Drop's toolbar.

**What it keeps in your browser.** Your Drop's address; your sign-in, which is the tokens your Drop issues and the account name and email it returns; and your settings: where the hand shows, the sites where Drop stays, and where comments go on each site. Until you close the browser, it also keeps the list of sites where you have notes or reviews. The extension never sees your password, and your sign-in never reaches the websites you visit.

**Your notes.** Notes are private to you in your Drop's Browser notes folder. A review's comments and replies are seen, with your name, by the people that review is shared with. They also see your face and cursor while you have the toolbar open there.

**Your control.** Every site permission is optional and can be taken back in the extension's settings or your browser's. [Disconnect](#disconnect) the extension in its settings, or on Drop's Agents page. Delete notes and comments in Drop.

**Questions.** Contact whoever runs your Drop through its [contact page](/abuse), or open an issue at [github.com/vite-hub/drop](https://github.com/vite-hub/drop/issues).
