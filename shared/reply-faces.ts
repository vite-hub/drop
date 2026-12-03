/**
 * Who replied, as a stack of faces on a comment's pin: one piece for a drop's own frame (plan-runtime.ts) and a live
 * site through review.js (review-script.ts). faceStack(into, people, total, chip, more) draws people, three faces, or
 * two and the count of the rest once total passes three; chip(person) makes a face and more(n) the count. faceTint
 * gives a person the colour of their initials, the same in both.
 */
export const REPLY_FACES = String.raw`function faceTint(name) {
    let hash = 0;
    for (const c of String(name || "?")) hash = (hash * 31 + c.charCodeAt(0)) | 0;
    return "oklch(.5 .13 " + (Math.abs(hash) % 360) + ")";
  }
  function faceStack(into, people, total, chip, more) {
    for (const person of people.slice(0, total > 3 ? 2 : 3)) into.appendChild(chip(person));
    if (total > 3) into.appendChild(more(total - 2));
  }`

/** The faces' look inside scope: size px round, ringed in ring, its initials text px. */
export const replyFacesCss = (scope: string, size: number, ring: string, text: number) =>
  `${scope} .chip{display:grid;place-items:center;width:${size}px;height:${size}px;margin-left:-3px;overflow:hidden;border-radius:50%;color:#fff;font:600 ${text}px/1 ui-sans-serif,system-ui,sans-serif;box-shadow:0 0 0 1.5px ${ring}}` +
  `${scope} .chip:first-child{margin-left:0}${scope} .chip img{width:100%;height:100%;object-fit:cover}` +
  `${scope} .more{margin-left:4px;font:600 10px/1 ui-sans-serif,system-ui,sans-serif}`
