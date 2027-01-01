# Releasing Drop

Drop has one version, the `version` in the root `package.json`. A release publishes everything that carries it:

| What | Where it goes |
| --- | --- |
| The Docker image | `ghcr.io/vite-hub/drop` as `X.Y.Z`, `X.Y` and `latest` |
| The browser extension | The Chrome Web Store and Firefox Add-ons, plus its packages on the GitHub release |
| The notes | The GitHub release `vX.Y.Z`, and **What's new** in every Drop that runs the version |

**drop.vitehub.dev doesn't wait for a release.** Workers Builds deploys every push to `main`, and the image tags `main` and `sha-<commit>` follow it too. A release is for what people install and pin: the image a self-hoster runs and the extension in their browser. The [mention listener](content/docs/mentions.md) follows the site instead: every build packs it as `/drop-mentions.tgz` with the current version, so its scripts can change while the number stays the same.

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
3. **Write the notes** (next section), commit them to `main` as `docs: notes for X.Y.Z`, and wait for the release PR's `release notes` status. The notes ship inside the Worker, so check that `ci` stays green on that commit. When it fails on `workerUpload.gzipKiB`, raise that ceiling in `perf/budget.json` by what the notes added, in a pull request.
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

`content/releases/X.Y.Z.md` appears on `/docs/changelog` and opens the GitHub release. Lead with the change most people will use. See [0.5.1](content/releases/0.5.1.md) for a release with two pictures.

```md
---
title: Choose the actions on your review pill
date: 2026-12-11
---

Open **⋯ → Customize pill…** and check **Activity** to keep it on the bar.

![Activity checked in Customize pill and visible beside Share](/releases/0.5.1/customize-pill.webp)

---

### Review one file at a time

Pick a file in the tree to read its diff.

![The file tree next to the selected file's changes](/releases/0.5.1/file-tree.webp)

- **Fixes** to pasting links in comments.

---

**Self-hosting.** This release migrates the database. Drop backs up SQLite first. If you use D1, make a backup before upgrading.
```

- **The title** is the one change most people will notice, as a sentence without a full stop. The app shows it as the headline.
- **Write one short lead.** Name the action, where to find it and what changes. Keep setup and required actions visible. Put secondary changes between two Markdown horizontal rules (`---` with blank lines around each). The site folds that middle section. GitHub shows all three sections. Put migrations and upgrade steps after the second rule. Omit both rules when there is nothing to fold.
- **Show one result up front.** For a control that needs a demonstration, use a small local example with keyboard support, reduced motion and no saved changes. For example, 0.5.1 sets `demo: pill` for the working checkboxes in `ReleasePill.vue` and keeps the equivalent screenshot in the middle section for GitHub. Use that demo only for pill customization. For other changes, lead with one screenshot or just text.
- **Choose the pictures separately for each change.** Start with the one that best shows what someone can do now. Show a useful result with realistic data and crop to the relevant controls. Check that the change is clear at phone width. Skip a picture if the sentence already says it all.
- **Put each picture next to its change.** Usually one or two pictures are enough. Use a third only for a distinct change that needs it. Three is the limit for the whole release, and a fixes-only release can have none. Give the next illustrated change a short heading. Keep smaller changes and fixes in a short list at the end.
- **Capture the result** with comark-ui's `::screenshot`. Use `::compare` only when seeing the old screen helps. Render the figure and save it at 2× scale, about 1200 pixels wide, as `public/releases/X.Y.Z/<name>.webp`. Link it as a plain Markdown image with descriptive alt text. The release job points every `/` link at drop.vitehub.dev for GitHub.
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
