# The deck

`wrapped.json` holds the `brand` and the `slides`. The full example is [example/wrapped.json](example/wrapped.json), built against [example/ledger.json](example/ledger.json): a fictional team's year in 13 slides that uses every layout to show them all. A real deck repeats `bignum` and `toplist` and leaves out the layouts it has no numbers for.

## Brand

```json
{
  "brand": {
    "name": "Fernwood",
    "year": 2026,
    "tagline": "Made by the whole team",
    "colors": { "primary": "#FF5A1F", "deep": "#1A1446", "soft": "#FFD6C2" },
    "logo": "brand/logo.svg",
    "mark": "brand/mark.svg"
  },
  "slides": []
}
```

| Field | What it does |
| --- | --- |
| `name` | Shown in every slide's top bar when there's no `logo`, and in the share card. |
| `year` | The cover's title unless the cover sets one, and the only number copy may hold as digits. |
| `title` | Optional: the page title and share-card file name. Defaults to `<name> Wrapped <year>`. |
| `tagline` | Optional: the share card's footer, beside the name, and with the title the link preview's description. |
| `terms` | Optional: names with digits that copy may hold, written whole, such as `["Nuxt 4", "Vue 3"]`. Any other digit in copy is an error. |
| `private` | Optional: names and handles the page may never show, such as `["Ana", "ana-dev"]`: the person who built the Wrapped, the account's owner, anyone who didn't ask to be in it. The build and the check fail when one appears anywhere in the page. The list itself stays out of the page. |
| `colors` | Six-digit hex. `primary` is the loud brand colour, `deep` a dark shade of it (7:1 against white), `soft` a pale tint (7:1 against black). Take them from the brand's site or design file; the build warns when one is too light or too dark for its role, and picks the ink and the arcs' colours so text keeps 4.5:1. |
| `logo` | Optional: an SVG file, relative to the folder. It's painted in each theme's ink, so a one-colour logo works best. |
| `mark` | Optional: the brand's symbol as an SVG of `<path d>` shapes. It decorates covers, collages and the share card; without one, the slides use a thick arc. |

## Slides

Every slide has an `id` (short, unique), a `layout` and a `theme`, and any of these:

- `kicker`: a small uppercase line above the title, such as "Your top repos". Most slides don't need one.
- `title`: the big line. `*word*` highlights a word in a block of colour, and `\n` breaks the line where you want.
- `body`: a line or a list of lines under the title, on the layouts that take one.
- `moment`: the joke or the reveal, in a block at the bottom. Keep it for the few slides that have one.
- `source`: the small footer line, naming where the slide's numbers came from.

All copy may hold `{{id}}` placeholders, which render the ledger's `display` (or its `value`, formatted). The only digits copy may hold are the brand's year, its name and `terms` written whole, and, in a `source`, a day beside a month name ("read on 2 Dec"); the build rejects any other, so a number that isn't in the ledger can't reach the page.

Each slide is one title, one number and one short line. The build holds copy to that:

- **No echo.** A placeholder shows once per slide. The title sets the hero number up ("You shipped a lot") and never repeats it ("{{code.commits}} commits" above the count); the build rejects an echo.
- **Few eyebrows.** `kicker` and `moment` each sit on at most about a third of the slides; the build warns past that. A slide with both reads as a form.
- **About 15 words.** The build warns when a slide's kicker, title, body and moment pass 15 words.
- **One slide, one fact.** No two slides lead with the same stat; the build warns when they do. Cut one or give it another number.
- **Celebrate only.** Copy never says "runner-up", "second place", "lowest" or "fewest"; the build rejects them. A Wrapped names the winner alone or leaves the line out.

## Layouts

| Layout | Shows | Needs | Takes |
| --- | --- | --- | --- |
| `cover` | The year, huge, split over two lines, on the brand's arcs. Opens the deck. | | `kicker`, `title`, `body`, `moment`, `source` |
| `bignum` | One giant number, counted up. | `stat` | `kicker`, `title`, `body`, `moment`, `source` |
| `stack` | Two or three numbers in bands, each with a label. | `stats`: `[{ "id", "label" }]`, 3 at most | `kicker`, `title`, `moment`, `source` |
| `toplist` | A numbered top five with bars, in the "top songs" style. | `list`: a ledger list of `{ label, value }`, largest first | `kicker`, `title`, `moment`, `source` |
| `bars` | A month or hour series as columns, the peak marked. | `list`: a ledger list of `{ label, value }` | `kicker`, `title`, `body`, `source` |
| `collage` | A wall of names, sized by value when they have one. | `list`: a ledger list of names or `{ label, value }` | `kicker`, `title`, `moment`, `source` |
| `statement` | One huge sentence. | `title` | `kicker`, `body`, `moment`, `source` |
| `awards` | Up to six people, each with an award and, when it's strong, its number. Every award is a first place given to someone the user names; drop `statId` when the number is thin (under 10, the build warns) and the award stands alone. | `items`: `[{ "name", "award", "statId"? }]` | `kicker`, `title`, `source` |
| `timeline` | Up to about six dated events down a track. | `list`: a ledger list of `{ month, headline }` | `kicker`, `title`, `source` |
| `archetype` | A reveal: "You were The Finishers". | `title` | `kicker`, `body`, `moment`, `source` |
| `summary` | Up to five numbers in a grid, and the button that downloads the share card. Closes the deck. | `stats`: `[{ "id", "label" }]` | `title`, `source` |

## Themes

Each slide's `theme` is one of these. Neighbouring slides take different ones; the build rejects a repeat.

| Theme | Background | Use it for |
| --- | --- | --- |
| `primary` | the brand colour | covers, peaks, the archetype: the loudest moments |
| `deep` | the dark shade | big numbers and the summary |
| `soft` | the pale tint | lists and name walls |
| `ink` | near-black | statements and timelines |
| `white` | white | stacks and awards |
| `paper` | off-white | a quiet number before a loud one |

A deck of 10 to 14 slides reads as a story; past about 14 people stop reading, and the build warns past 16. A good order: the cover, the biggest total, where it went (a top list), something personal (a word, an hour, a habit), speed, the busiest month, the people or customers, what shipped, the awards, who they became (the archetype), the summary.
