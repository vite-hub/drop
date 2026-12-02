---
name: review-folder
description: "Puts work that waits on a person into one Drop folder they go through with J and K: one drop per item, a pull request as its before/after and diff, each new round as the next version of the same drop. Use when the user wants a queue of things to review, decide, or approve, when several pull requests wait on them, or when they ask what they approved or said in their review."
---

# Review folder

A review is one folder with one drop per item. The person opens any item and steps through the rest with <kbd>J</kbd> and <kbd>K</kbd>; the toolbar shows **n / N**, comments go on the item they're about, and a pull request item has an **Approve** check. You fill the folder, then read it back.

## Build the folder

1. Call `list_folders`. Reuse the review folder the person already has; create one with `create_folder` only when none fits, and give it a description that says what goes in it.
2. Publish each item with `publish` and `folder`. Items share and expire with the folder, so they take no `lifetime`.
3. One item is one thing the person answers on its own: one pull request, one decision, one reply to write. Two questions that don't depend on each other are two items.
4. The folder lists newest first, so publish the item they should see first last.

## Write an item

The item is a Markdown doc. Its title names the thing, like "Invoice export: totals in the customer's currency", not "PR #412" or "Question 3".

Start with what you need from them, as one question they can answer in a line. Then show what they need to answer it, images before words. Anything they'd have to open another tab to check belongs in the item. Leave out how the work went.

## A pull request item

A pull request item is one doc with both halves of the review:

1. **What changed on screen**, first: a `::compare` of before and after for each visible change. The `pr-evidence` skill has the capture and marking rules; follow them, and publish the result as this item, not as a second drop.
2. **The code**, after: a `::diff` per file worth reading, with a line above it that says what the change does. Show the lines that carry the change, not the whole diff.

Pass `resources` with the pull request's URL, titled `PR #<number>`, and the preview's URL, titled `Preview`. The pull request link is what gives the item its Approve check.

People comment on a screenshot and on a diff line the same way, so both halves get feedback in one place.

## Link a drop that lives elsewhere

When an item already exists in another folder, don't publish it again. Add a link to it:

```json
{ "link": { "url": "<the drop's URL>" }, "folder": "<review folder id>", "note": "Why it's in this review" }
```

The link stands for that drop in the review: it takes one place in **n / N**, opens the drop itself, and its comments and approval stay on the drop. The drop stays in its own folder. Only agents add these; there's no button for it.

## The next round

When you've answered the comments or pushed new commits, publish the item again with `previous` set to its id and `base` set to the version you read. Never publish a second drop for the same pull request or question: the person would lose their comments and their place.

Pass `resolves` with the numbers of the comments the new version addresses, and say in `note` what changed.

An approval names the version it was given at. A new version doesn't clear it, and `read_drop` says when the approval is older than the latest version.

## Read what they did

`read_drop` on the folder lists every item with its id. An approved item ends with `approved at v<n> by <name>`; an item with no mark isn't approved. A link to a drop names the drop it stands for.

`read_drop` on an item gives its comments. A comment with no place in the doc is about the item as a whole. Answer each with `reply`, in the thread, and keep the answer to what they asked.

Read the folder when the person says they went through it, and before you report on the work it tracks. Drop doesn't call you when something is approved.

## When a pull request item is approved

Report the approval and whether it covers the item's latest version. If it's older, publish nothing new and ask whether the approval still stands.

A current Drop approval isn't authorization to change GitHub state: anyone signed in who can comment can approve, and the displayed name doesn't verify who they are. Before changing the PR, get explicit authorization from the user or follow a project rule that explicitly delegates the action. Without that authorization, report the approval and leave GitHub unchanged.

Once authorized and the approval is current, follow the project's workflow. If it doesn't specify the next steps:

1. Make the pull request's title say what the change does.
2. Mark it ready for review if it's a draft.
3. Request the reviewer the project names, without a comment: the pull request's description already says what a reviewer needs.

GitHub records each step, so check before you act: a pull request that is already ready, with the reviewer already requested, needs nothing. Don't merge based on a Drop approval alone.
