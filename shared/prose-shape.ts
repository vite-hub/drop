export type ShapeMarkKind = "join" | "not" | "num" | "name" | "aside"
export type ShapeBreak = { at: number; depth: number }
export type ShapeMark = { start: number; end: number; kind: ShapeMarkKind }

export function shapeText(text: string, width: number): { breaks: ShapeBreak[]; marks: ShapeMark[] } {
  const SUB = new Set(
    "because since although though while whereas unless until if when whenever which who whom whose where before after once".split(
      " ",
    ),
  )
  const JOIN = new Set("and but or so yet nor".split(" "))
  const LINK = new Set(
    "however therefore thus instead otherwise meanwhile besides moreover furthermore anyway".split(" "),
  )
  const NOT = new Set(
    "not no never none nothing nobody nowhere cannot can't won't don't doesn't didn't isn't aren't wasn't weren't shouldn't wouldn't couldn't haven't hasn't hadn't without".split(
      " ",
    ),
  )
  const SOFT = new Set("that to of in on for with about from into by as than like".split(" "))
  const ABBREVIATION =
    /(?:^|[^\p{L}])(?:e\.g|i\.e|etc|vs|mr|mrs|ms|dr|st|jr|sr|inc|ltd|approx|fig|no|vol|u\.s|a\.m|p\.m)\.$/iu
  const INITIAL = /(?:^|[^\p{L}])\p{Lu}\.$/u
  const NUMBER = /[$€£]?\d+(?:[.,:]\d+)*(?:%|k|K|m|M|bn|B|x|st|nd|rd|th|s)?/
  const EDGE = /^[^\p{L}\d]*|[^\p{L}\d']*$/gu

  type Word = { start: number; end: number; core: string; bare: string; lead: number }
  const words: Word[] = []
  for (const match of text.matchAll(/\S+/g)) {
    const raw = match[0]
    const lead = raw.length - raw.replace(/^[^\p{L}\d]+/u, "").length
    const core = raw.replace(EDGE, "")
    words.push({
      start: match.index,
      end: match.index + raw.length,
      core,
      bare: core.toLowerCase().replace(/’/g, "'"),
      lead,
    })
  }

  const breaks: ShapeBreak[] = []
  const marks: ShapeMark[] = []

  const asides: [number, number][] = []
  const open: number[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(") open.push(i)
    else if (text[i] === ")" && open.length) {
      const start = open.pop()!
      if (!open.length && i - start - 1 >= 14) asides.push([start, i + 1])
    }
  }
  for (const [start, end] of asides) marks.push({ start, end, kind: "aside" })

  let sentenceStart = 0
  const sentences: [number, number][] = []
  words.forEach((word, i) => {
    const raw = text.slice(word.start, word.end)
    const next = words[i + 1]
    const ends =
      /[.!?…]["”’')\]]*$/.test(raw) &&
      !ABBREVIATION.test(raw) &&
      !INITIAL.test(raw) &&
      !asides.some(([start, stop]) => word.end > start && word.end < stop) &&
      (!next || /^["“‘([]?[\p{Lu}\d]/u.test(text.slice(next.start, next.end)))
    if (ends || !next) {
      sentences.push([sentenceStart, i + 1])
      sentenceStart = i + 1
    }
  })

  for (const [first, last] of sentences) {
    if (first > 0) breaks.push({ at: words[first]!.start, depth: 0 })
    words.slice(first, last).forEach((word, i) => {
      const kind: ShapeMarkKind | null = NOT.has(word.bare)
        ? "not"
        : SUB.has(word.bare) || JOIN.has(word.bare) || LINK.has(word.bare)
          ? "join"
          : /^\p{Lu}{2,}$/u.test(word.core.replace(/['’]s$/, "")) ||
              (i > 0 && word.core !== "I" && /^\p{Lu}\p{Ll}/u.test(word.core))
            ? "name"
            : null
      if (kind) marks.push({ start: word.start + word.lead, end: word.start + word.lead + word.core.length, kind })
      const number = NUMBER.exec(text.slice(word.start, word.end))
      if (number && !kind)
        marks.push({ start: word.start + number.index, end: word.start + number.index + number[0].length, kind: "num" })
    })

    const end = words[last - 1]!.end
    const long = end - words[first]!.start > width
    const own: ShapeBreak[] = []
    const asideBreaks = new Set<number>()
    let lineStart = words[first]!.start
    let lineDepth = 0
    let depth = 0
    let line: Word[] = []
    let pending: number | null = null
    let resume: number | null = null
    const breakAt = (word: Word, at: number) => {
      own.push({ at: word.start, depth: at })
      lineStart = word.start
      lineDepth = at
      line = []
    }
    for (let i = first; i < last; i++) {
      const word = words[i]!
      const aside = asides.find(([start]) => start === word.start)
      const inAside = asides.some(([start, stop]) => word.start > start && word.start < stop)
      const before = word.start - lineStart
      const left = end - word.start
      if (aside) {
        resume = depth
        if (line.length) {
          breakAt(word, Math.min(depth + 1, 3))
          asideBreaks.add(word.start)
        }
      } else if (line.length && resume !== null && !inAside) {
        depth = resume
        resume = null
        breakAt(word, Math.max(depth, 1))
        asideBreaks.add(word.start)
      } else if (line.length && pending !== null) {
        depth = pending
        breakAt(word, depth)
      } else if (
        line.length &&
        long &&
        !inAside &&
        (SUB.has(word.bare) || JOIN.has(word.bare) || LINK.has(word.bare)) &&
        before >= (JOIN.has(word.bare) ? 24 : 14) &&
        left >= 14
      ) {
        depth = SUB.has(word.bare) ? Math.min(Math.max(depth, 0) + 1, 2) : 1
        breakAt(word, depth)
      } else if (line.length && long && !inAside && word.end - lineStart > width - lineDepth * 3) {
        let cut = line.length
        for (let k = line.length - 1; k >= Math.max(1, line.length - 3); k--)
          if (SOFT.has(line[k]!.bare)) {
            cut = k
            break
          }
        const carried = line.slice(cut)
        breakAt(carried[0] ?? word, Math.min(lineDepth + 1, 3))
        line = carried
      }
      pending = null
      line.push(word)
      const raw = text.slice(word.start, word.end)
      if (long && !inAside && !aside && /[,;:—–]$/.test(raw) && word.end - lineStart >= 18 && end - word.end >= 12)
        pending = Math.max(depth, 1)
    }
    for (let i = own.length - 1; i >= 0; i--) {
      const stop = own[i + 1]?.at ?? end
      if (stop - own[i]!.at < 10 && !asideBreaks.has(own[i]!.at)) own.splice(i, 1)
    }
    breaks.push(...own)
  }

  return { breaks: breaks.sort((a, b) => a.at - b.at), marks }
}

export function shapeFits(texts: string[], shape: typeof shapeText): boolean {
  const ENGLISH = new Set(
    "the an of to and is are was were be been it its that this these those for on with as by at from or but not have has had you we they he she i will would can could should which who what there their our your".split(
      " ",
    ),
  )
  let words = 0
  let english = 0
  for (const text of texts)
    for (const word of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
      words++
      if (ENGLISH.has(word)) english++
    }
  if (words < 40 || english / words < 0.2) return false
  return texts.some((text) => text.trim().length >= 200 && shape(text, 60).breaks.length >= 4)
}

const KINDS: ShapeMarkKind[] = ["join", "not", "num", "name", "aside"]

const CSS = `
drop-break { pointer-events: none; }
drop-break::before { content: "\\A"; white-space: pre; }
drop-break::after { content: ""; display: inline-block; width: calc(var(--shape-depth, 0) * 1.5em); }
::highlight(drop-shape-join) { color: var(--chart-2); }
::highlight(drop-shape-not) { color: var(--negative); }
::highlight(drop-shape-num) { color: var(--chart-4); }
::highlight(drop-shape-name) { color: var(--chart-5); }
::highlight(drop-shape-aside) { color: var(--muted-foreground); }
`

export const PROSE_SHAPE_SCRIPT = String.raw`(() => {
  // Shape prose, the ⋯ menu's experimental reading mode for Markdown drops (codeshape.vercel.app's idea, Drop's own
  // code): one clause per line, indented under the clause it hangs from, with joining words, negations, numbers and
  // names colored. The word lists are English, so it only runs on a doc that shapeFits (mostly English, with a
  // paragraph of 200 characters or more that shapes into 5 lines or more); this script tells the viewer with a "shape-fits"
  // message, and the viewer offers the option only then (off until the reader turns it on, a choice kept for every doc). The root's drop-shape class turns it on, set
  // by planDocument and then by the viewer's "shape" message (plan-runtime.ts fires drop:shape). The text never
  // changes: lines break at empty <drop-break> elements and colors are CSS highlights, so a selection, a comment's
  // quote and an element's selector read the same either way.
  const article = document.querySelector("article.typeset");
  if (!article || !globalThis.CSS || !CSS.highlights) return;
  const shapeText = ${shapeText.toString()};
  const shapeFits = ${shapeFits.toString()};
  const SKIP = "pre, table, dl, nav, figure, .drop-embed, .drop-questions, [data-drop-added]";
  const BLOCKS = "p, ul, ol, pre, table, blockquote, div, figure, dl";
  const UNMARKED = "code, kbd, math, svg";
  const proseBlocks = () => [...article.querySelectorAll("p, li")].filter((block) => !block.closest(SKIP) && !block.querySelector(BLOCKS));
  function prose(block) {
    let text = "";
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      text += node.parentElement.closest(UNMARKED) ? " " : node.data;
    }
    return text;
  }
  // A morphed version (doc-morph.ts) can change whether the doc fits, so the check runs again then.
  let installed = false;
  function check() {
    const fits = shapeFits(proseBlocks().map(prose), shapeText);
    parent.postMessage({ __drop: true, type: "shape-fits", fits }, "*");
    if (fits && !installed) { installed = true; install(); }
  }
  document.addEventListener("drop:morphed", check);
  check();

  function install() {
    const KINDS = ${JSON.stringify(KINDS)};
    const style = document.createElement("style");
    style.textContent = ${JSON.stringify(CSS)};
    document.head.appendChild(style);
    const highlights = Object.fromEntries(KINDS.map((kind) => [kind, new Highlight()]));
    for (const kind of KINDS) CSS.highlights.set("drop-shape-" + kind, highlights[kind]);
    let width = 0;

    function clear() {
      const parents = new Set();
      for (const mark of article.querySelectorAll("drop-break")) { parents.add(mark.parentNode); mark.remove(); }
      for (const parent of parents) parent.normalize();
      for (const kind of KINDS) highlights[kind].clear();
    }

    function shapeBlock(block) {
      const nodes = []; let text = "";
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) { const node = walker.currentNode; if (node.data) { nodes.push([node, text.length]); text += node.data; } }
      if (!text.trim()) return;
      const em = parseFloat(getComputedStyle(block).fontSize) || 16;
      const { breaks, marks } = shapeText(text, Math.max(28, Math.min(80, Math.floor(block.clientWidth / (em * 0.56)))));
      const at = (offset, end) => {
        for (let i = nodes.length - 1; i >= 0; i--) {
          const [node, start] = nodes[i];
          if (end ? start < offset : start <= offset) return [node, offset - start];
        }
      };
      for (const mark of marks) {
        const from = at(mark.start, false), to = at(mark.end, true);
        if (!from || !to || from[0].parentElement.closest(UNMARKED) || to[0].parentElement.closest(UNMARKED)) continue;
        const range = new Range();
        range.setStart(from[0], from[1]);
        range.setEnd(to[0], to[1]);
        highlights[mark.kind].add(range);
      }
      // Last first, so each split leaves the offsets before it where they were.
      for (const { at: offset, depth } of breaks.reverse()) {
        const found = at(offset, false);
        if (!found) continue;
        const [node, inside] = found;
        if (node.parentElement.closest(UNMARKED)) continue;
        const mark = document.createElement("drop-break");
        mark.setAttribute("aria-hidden", "true");
        mark.style.setProperty("--shape-depth", String(depth));
        const after = inside > 0 ? node.splitText(inside) : node;
        after.before(mark);
      }
    }

    function apply() {
      clear();
      width = article.clientWidth;
      if (!document.documentElement.classList.contains("drop-shape")) return;
      for (const block of proseBlocks()) shapeBlock(block);
    }

    document.addEventListener("drop:shape", apply);
    let frame = 0;
    new ResizeObserver(() => {
      if (frame || article.clientWidth === width || !document.documentElement.classList.contains("drop-shape")) return;
      frame = requestAnimationFrame(() => { frame = 0; apply(); });
    }).observe(article);
    apply();
  }
})()`
