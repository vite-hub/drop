# Releasing Drop

Drop has one version, the `version` in the root `package.json`. A release publishes everything that carries it:

| What | Where it goes |
| --- | --- |
| The Docker image | `ghcr.io/vite-hub/drop` as `X.Y.Z`, `X.Y` and `latest` |
| The browser extension | The Chrome Web Store and Firefox Add-ons, plus its packages on the GitHub release |
| The notes | The GitHub release `vX.Y.Z`, and **What's new** in every Drop that runs the version |

**drop.vitehub.dev doesn't wait for a release.** Workers Builds deploys every push to `main`, and the image tags `main` and `sha-<commit>` follow it too. A release is for what people install and pin: the image a self-hoster runs and the extension in their browser.

The npm module `@vite-hub/drop` in `packages/nuxt` has its own version and its own tag, `nuxt-vX.Y.Z`.

## How a release happens

In **Settings → Actions → General → Workflow permissions**, enable **Allow GitHub Actions to create and approve pull requests** so uppt can open the release PR with `GITHUB_TOKEN`.

1. **Every push to `main` updates the release PR.** [uppt](https://github.com/danielroe/uppt) reads the conventional commits since the last tag, picks the next version, and opens or updates a draft PR from `release/vX.Y.Z` titled `chore: release vX.Y.Z`, with the commit list as its body. Below 1.0, a `feat` raises the patch and a breaking change raises the minor.
2. **Someone writes the notes** in `content/releases/X.Y.Z.md` and pushes them to `main`. The release PR's `release notes` status turns green once the file is there.
3. **Merging the release PR releases.** `release.yml` tags the merge commit `vX.Y.Z`, creates the GitHub release, and runs itself on the tag: `image` and `extension` publish, and `notes` puts the notes above the commit list.

To release a version other than the one uppt picked, change `version` in `package.json` on the release branch. uppt keeps it on later pushes. Push nothing else to that branch: uppt rebuilds it from `main`.

## Release once a week

Do this on Fridays, or earlier when a fix shouldn't wait.

1. **Find the release PR**: `gh pr list --search "head:release/v"`. With none open, nothing changed since the last release, and there is nothing to do.
2. **Check `main`.** Its newest commit has green `ci` and `image` runs, and <https://drop.vitehub.dev/api/health> answers with that commit. Fix `main` first if not.
3. **Write the notes** (next section), commit them to `main` as `docs: notes for X.Y.Z`, and wait for the release PR's `release notes` status.
4. **Merge the release PR** with a squash, after marking it ready. The pull request has no CI of its own: GitHub runs no workflows for a pull request that Actions opens, which is why step 2 checks `main`.
5. **Watch the `release` run on the tag** until `image`, `extension` and `notes` finish, then check:
   - `docker buildx imagetools inspect ghcr.io/vite-hub/drop:X.Y.Z` lists amd64 and arm64.
   - The GitHub release is titled `Drop X.Y.Z`, opens with the notes, and has `drop-X.Y.Z-chrome.zip`, `drop-X.Y.Z-firefox-unsigned.xpi` and `drop-X.Y.Z-sources.zip`.
   - On the first release, submit the extension in both dashboards as described below. Once those listings are set up for CI, check the `extension` job's log for both stores accepting the upload. The stores review it before people get it.

## First extension release

CI builds and attaches the packages even when store publishing is disabled. Use those assets from the same GitHub release to create the stable listings:

1. **Chrome Web Store:** Create an item in the Developer Dashboard and upload `drop-X.Y.Z-chrome.zip`. Fill in the listing details and submit it for review. After the first submission, set `CWS_PUBLISHER_ID` and `CWS_ITEM_ID` for the stable item and configure the `CWS_CLIENT_ID`, `CWS_CLIENT_SECRET` and `CWS_REFRESH_TOKEN` secrets for later releases. The API updates an existing item; it doesn't create the first listing.
2. **Firefox Add-ons:** Submit a new listed add-on on addons.mozilla.org using `drop-X.Y.Z-firefox-unsigned.xpi`. Provide `drop-X.Y.Z-sources.zip` for review and fill in the listing details. Keep the stable Gecko ID `drop@vitehub.dev` from the package. After the listing is set up, set `AMO_LISTED_READY` to `true` and configure the `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` secrets. Beta signing uses the same credentials but doesn't use that variable.

Enable automated publishing for the next version; don't resubmit the same version from CI.

## Write the notes

`content/releases/X.Y.Z.md` is for people who use Drop, not for people who read its commits. It shows on `/docs/changelog` and opens the GitHub release, so keep it short and let a picture carry the headline:

```md
---
title: Watch a drop from any agent
date: 2026-12-11
---

![Before, an agent asked you to come back; after, it answers your comment in seconds](/releases/0.5.0/watch.webp)

- **Any agent can wait for your comments** with the watch URL returned when its publish completes.
- **Shape prose**, experimental in a Markdown drop's ⋯, lays the text out like code.
- **Fixes** to pasting and the folded pill.

Self-hosting: this release migrates the database, and backs up only a SQLite one first.
```

The illustrated `0.4.0` notes are a site changelog example. The already-published GitHub release stays as it is; illustrated GitHub notes start with the next release.

- **The title** is the one change most people will notice, as a sentence without a full stop. The app shows it as the headline.
- **One picture under the title** shows that change: a `::compare` of before and after when something on screen moved, or a `::screenshot` with one or two marks when something new appeared. Write it with comark-ui's annotate blocks, render it, and save a screenshot of the figure as `public/releases/X.Y.Z/<name>.webp` at 2× scale, about 1200 pixels wide. The notes link it as a plain Markdown image, since GitHub renders neither comark blocks nor a root-relative path; the release job points `/` links at drop.vitehub.dev. Its alt text says what the picture shows. A release nobody sees, such as fixes only, needs no picture.
- **The body** is three to five lines of one sentence each, the one that matters most first. Say what someone can do now, in the words the interface uses. Fold every small fix into one **Fixes** line that names the areas.
- **Leave out** what nobody sees: `ci`, `test`, `chore` and `refactor` commits, dependency bumps, internals, and how a change works.
- **Start from the release PR's commit list**, and open a pull request whenever its title doesn't say what changed for a person.
- **Say when the release migrates the database**: `git diff --stat vPREVIOUS..origin/main -- server/databases/default/migrations` is empty when it doesn't. Drop backs up only a SQLite database before it migrates, so say that a D1 one gets no copy. The self-hosting docs send people to the notes for this.
- **The date** is the day of the release.

## When a release fails

A run on a tag uses the workflows as they are at that tag, so a fix on `main` never reaches a release that's already tagged.

- **A job failed for a passing reason**, such as a registry or a store that didn't answer: `gh run rerun <run> --failed`.
- **The tag exists and its run never started**: Check that the GitHub release exists. If uppt tagged the commit but didn't create the release, create it on the existing tag first (`gh release create vX.Y.Z --verify-tag --generate-notes`). The extension and notes jobs need that release to exist. Then run `gh workflow run release.yml --ref vX.Y.Z`.
- **Anything else**: fix it on `main` and release the next patch. A store refuses a version it already has, so this is also the way out when one store took the extension and the other didn't. Never move or delete a tag: images and store listings already carry its number.
- **The release was merged without notes**: it still publishes, with the commit list only, and the app shows no **What's new** for it. Cover its changes in the next release's notes.
