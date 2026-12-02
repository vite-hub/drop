# The ledger

`ledger.json` is an object of stats keyed by id. Every number, name list and word the slides show lives here, with enough provenance that someone can check it a year later. Only the prep scripts write it.

```json
{
  "code.prs.merged": {
    "value": 1288,
    "label": "pull requests merged",
    "source": "GitHub (fernwood)",
    "method": "scripts/github.mjs: gh search prs --merged in the window, bots excluded",
    "readAt": "2026-12-01",
    "window": "2026-01-01..2026-11-30",
    "confidence": "exact",
    "display": "1,288"
  }
}
```

The full example is [example/ledger.json](example/ledger.json), with its deck in [example/wrapped.json](example/wrapped.json).

## Fields

| Field | What it holds |
| --- | --- |
| `value` | A number, a string (a word, a month, a name), a list of strings, or a list of `{ "label", "value" }`. A timeline's list holds `{ "month", "headline" }`. |
| `label` | What the number counts, in lower case: `pull requests merged`. The summary and share card use it when a slide gives no label. |
| `source` | The system it came from, with the account or workspace: `GitHub (fernwood)`, `PostHog (prod)`. |
| `method` | The script and the query, with every filter: what was excluded, how it was deduplicated, what was sampled. |
| `readAt` | The day the script read it, `YYYY-MM-DD`. |
| `window` | The period it covers, `2026-01-01..2026-11-30`, or one day for a snapshot such as a customer count. |
| `confidence` | `exact` for a count, `rough` for an estimate, a sample, or a lower bound. |
| `display` | Optional: the text the page shows, such as `1,288`, `19 hours` or `182K`. Without it the page formats `value`. It holds one number, the value rounded, and the build rejects any other: `88 million` for 87,950,552 passes; `99,000`, `-4,212` or `4,212, up 40%` for 4,212 don't. A lone `m` or `k` after the number reads as million or thousand, so write `5 min`, not `5m`. A unit after the number (`42 minutes`) renders smaller beside it. |

Ids are dotted by source and subject (`code.commits`, `code.commits.by_repo`, `support.median_reply`) so the deck reads as a map of the ledger.

## Rules that keep it honest

- **Exclusions apply everywhere.** Drop bots, test accounts and internal users from the raw rows once, before any count, so no total, top five or award can pick one. Name the exclusion in `method`.
- **A partial period says so.** A year that ends today is `January to November 2026` in the cover's `source`, and no slide compares it with a full year as if it were one: a cut-short year reads as a decline.
- **Read headline numbers twice.** Any number a slide shows big gets a second read by another route: the API against the UI's count, a total against the sum of its parts, a sample checked by hand. When the two disagree, find out why before you pick one.
- **Rough is rough.** A sampled, scaled or partly missing number is `rough`, and its `display` is rounded to what you can defend: `182K`, not `182,417`; the build warns when a rough display keeps more than three significant digits. A `+` rounds down (`180K+` for 182,417; `100+` for 104). The copy states the number plainly, with no "about" or "at least", and the slide's `source` says how it was counted ("sampled sessions").
- **Leave contact details out.** Keep emails and phone numbers out of the ledger. The build checks for emails and for phone numbers in displayed text; it leaves provenance out of the published HTML. People appear by first name in a Wrapped for the team they belong to; a public Wrapped of an open-source project may name contributors by their public GitHub login, in lists, not in a ranking of people. A customer's name appears only where the audience may see it.
- **One person's data isn't the team's.** A meeting recorder, a calendar, a tool's usage or an inbox that belongs to one person tells their year, not the team's, even when their account can read it. Leave it out of a team Wrapped, and never name the person whose account you read from unless they ask to be in it; credit the work to a team or an area. Put their names and handles in the deck's `brand.private`, and keep paths such as `/home/<user>/…` out of labels and logos: the build and the check fail on both.

## Where moments come from

| Source | How to read it | Moments it gives |
| --- | --- | --- |
| GitHub | `gh api`, `gh search prs`, `git log` on each default branch. Check `incomplete_results` before using search's `total_count` as exact. If true, retry or narrow the query until complete, or mark the result `rough`. Search returns at most 1,000 rows: count rows only below that, or split the query by month | commits, PRs merged, median time to merge, top repos, busiest month or hour, the most common word in PR titles, most reviews given, biggest cleanup (lines deleted), first-time contributors |
| Product analytics (PostHog, Amplitude, Plausible) | Its query API or an export, through Executor when it has the app | active users or accounts per month, the peak month, top features or pages, sessions, the busiest day, countries reached |
| CRM and billing (HubSpot, Stripe) | Their APIs | customers now, new customers this year as a name wall, the first customer in a new country, deals won |
| Support (Intercom, Front, a shared inbox) | Their APIs | threads answered, median first reply, the busiest day, the most asked-about topic |
| Changelog, releases, project tracker | The repo's releases, Linear or Jira | a timeline of launches, issues closed, the longest-open issue finally closed |
| Social and community (Discord, X, YouTube) | Their APIs or exports | followers gained, the post that went furthest, messages in the community |
| npm | `api.npmjs.org/downloads/range/<from>:<to>/<package>`, one package per call | downloads, the busiest month, the most downloaded packages in a set you name first |

A moment is stronger as a comparison or a record than as a raw total: "your busiest month", "twice as fast as last year", "the first customer outside Europe". Compute those in the prep script and store the result as its own stat.
