import type { DropComment } from "./types"

type Message = Pick<DropComment, "authorId" | "agent">

export function answeredBy(thread: Message & Pick<DropComment, "replies">, origin: string) {
  const key = (message: Message) => JSON.stringify([message.authorId, message.agent?.name])
  const seen = new Set([key(thread)])
  const people: { name: string; image: string | null }[] = []
  for (const reply of thread.replies) {
    if (seen.has(key(reply))) continue
    seen.add(key(reply))
    const { name, image } = reply.agent ?? { name: reply.authorName, image: reply.authorImage }
    const url = image ? URL.parse(image, reply.agent ? origin : undefined) : null
    people.push({ name, image: url?.protocol === "https:" ? url.href : null })
  }
  return { repliers: people.slice(0, people.length > 3 ? 2 : 3), answered: people.length }
}

export const REPLY_FACES = String.raw`function faceTint(name) {
    let hash = 0;
    for (const c of String(name || "?")) hash = (hash * 31 + c.charCodeAt(0)) | 0;
    return "oklch(.5 .13 " + (Math.abs(hash) % 360) + ")";
  }
  function activityDots(compact) {
    const dots = document.createElement("span");
    dots.className = compact ? "drop-dots compact" : "drop-dots";
    dots.setAttribute("aria-hidden", "true");
    dots.innerHTML = "<i></i><i></i><i></i>";
    return dots;
  }
  function activityBadge(into, activity, unread, full) {
    if (unread) {
      const dot = document.createElement("span");
      dot.className = "drop-unread";
      dot.setAttribute("aria-label", "Unread reply");
      into.appendChild(dot);
    }
    if (!activity) return;
    const label = activity.name + " \u00b7 " + activity.label + "\u2026";
    if (!full) {
      (into.querySelector("[data-busy]") || into).appendChild(activityDots(true));
      into.title = label;
      return;
    }
    const status = document.createElement("span");
    status.className = "drop-activity";
    status.title = label;
    if (activity.image) {
      const img = document.createElement("img");
      img.src = activity.image;
      img.alt = activity.name;
      img.referrerPolicy = "no-referrer";
      status.appendChild(img);
    }
    status.append(activity.label, activityDots(false));
    into.appendChild(status);
  }
  function faceStack(into, people, total, chip, more) {
    for (const person of people.slice(0, total > 3 ? 2 : 3)) into.appendChild(chip(person));
    if (total > 3) into.appendChild(more(total - 2));
  }`

export const replyFacesCss = (scope: string, size: number, ring: string, text: number) =>
  `${scope} .chip{display:grid;place-items:center;width:${size}px;height:${size}px;margin-left:-3px;overflow:hidden;border-radius:50%;color:#fff;font:600 ${text}px/1 ui-sans-serif,system-ui,sans-serif;box-shadow:0 0 0 1.5px ${ring}}` +
  `${scope} .chip:first-child{margin-left:0}${scope} .chip[data-busy]{position:relative;overflow:visible}${scope} .chip img{width:100%;height:100%;object-fit:cover;border-radius:50%}` +
  `${scope} .more{margin-left:4px;font:600 10px/1 ui-sans-serif,system-ui,sans-serif}`
