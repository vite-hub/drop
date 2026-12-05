export const CHANGED_MS = 2000

const UNSAFE =
  "script, iframe, object, embed, video, audio, canvas, dl.cfm, .cqz, .drop-doc-poll, .drop-embed, [data-drop-embed], [data-drop-image], [data-drop-media]"

// A new version of the same doc, in place: the viewer posts "morph" with the rendered body the frame shows (`before`)
// and the next one (`html`). Top-level blocks are matched by their markup; only the ones that differ are swapped, and
// the first block on screen that stays keeps its place. A block that needs a script to come alive, or front matter
// other than its date, can't be patched, and the frame answers fallback so the viewer loads the new version whole.
export const DOC_MORPH_SCRIPT = String.raw`(() => {
  const article = document.querySelector("main > article.typeset");
  if (!article) return;
  const UNSAFE = ${JSON.stringify(UNSAFE)};
  const DATE = ':scope > div[data-key="updated"]';
  const parse = (html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    return [...template.content.children];
  };
  const keyOf = (block) => {
    if (!block.matches("dl.cfm")) return block.outerHTML;
    const copy = block.cloneNode(true);
    copy.querySelector(DATE)?.remove();
    return copy.outerHTML;
  };
  // Pairs of [before, after] indexes that stay: the longest common run of blocks, past a shared start and end.
  function kept(a, b) {
    let start = 0, end = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start++;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
    const pairs = [];
    for (let i = 0; i < start; i++) pairs.push([i, i]);
    const n = a.length - start - end, m = b.length - start - end;
    if (n && m && n * m <= 250000) {
      const table = new Uint16Array((n + 1) * (m + 1));
      for (let i = n - 1; i >= 0; i--)
        for (let j = m - 1; j >= 0; j--)
          table[i * (m + 1) + j] = a[start + i] === b[start + j] ? table[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(table[(i + 1) * (m + 1) + j], table[i * (m + 1) + j + 1]);
      for (let i = 0, j = 0; i < n && j < m; ) {
        if (a[start + i] === b[start + j]) { pairs.push([start + i, start + j]); i++; j++; }
        else if (table[(i + 1) * (m + 1) + j] >= table[i * (m + 1) + j + 1]) i++;
        else j++;
      }
    }
    for (let k = end; k > 0; k--) pairs.push([a.length - k, b.length - k]);
    return pairs;
  }
  function morph(before, html) {
    if (document.documentElement.classList.contains("drop-shape")) return null;
    const live = [...article.children], old = parse(before), next = parse(html);
    if (live.length !== old.length || live.some((block, i) => block.localName !== old[i].localName)) return null;
    const pairs = kept(old.map(keyOf), next.map(keyOf));
    const stays = new Map(pairs.map(([i, j]) => [j, i]));
    const added = next.filter((_, j) => !stays.has(j));
    if (added.some((block) => block.matches(UNSAFE) || block.querySelector(UNSAFE))) return null;
    if (old.some((block, i) => block.matches("dl.cfm") && !pairs.some(([k]) => k === i))) return null;
    const staying = new Set(pairs.map(([i]) => live[i]));
    const anchor = live.find((block) => staying.has(block) && block.getBoundingClientRect().bottom > 0);
    const top = anchor && anchor.getBoundingClientRect().top;
    for (const [i, j] of pairs) {
      if (!live[i].matches("dl.cfm")) continue;
      const date = live[i].querySelector(DATE + " > dd"), fresh = next[j].querySelector(DATE + " > dd");
      if (date && fresh && date.innerHTML !== fresh.innerHTML) date.replaceChildren(...fresh.childNodes);
    }
    for (const block of live) if (!staying.has(block)) block.remove();
    let previous = null, changed = 0;
    next.forEach((block, j) => {
      const node = stays.has(j) ? live[stays.get(j)] : document.adoptNode(block);
      if (!stays.has(j)) {
        if (previous) previous.after(node);
        else article.prepend(node);
        if (node.localName !== "style") {
          changed++;
          node.classList.add("drop-changed");
          setTimeout(() => node.classList.remove("drop-changed"), ${CHANGED_MS});
        }
      }
      previous = node;
    });
    document.dispatchEvent(new Event("drop:morphed"));
    dispatchEvent(new Event("resize"));
    if (anchor) scrollBy({ top: anchor.getBoundingClientRect().top - top, behavior: "instant" });
    return changed;
  }
  addEventListener("message", (e) => {
    const m = e.data;
    if (!m || !m.__drop || e.source !== parent || m.type !== "morph") return;
    if (typeof m.before !== "string" || typeof m.html !== "string") return;
    const changed = morph(m.before, m.html);
    parent.postMessage(changed === null ? { __drop: true, type: "morphed", fallback: true } : { __drop: true, type: "morphed", changed }, "*");
  });
})()`
