import { isHistoryTransaction } from "@tiptap/pm/history"
import { absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from "@tiptap/y-tiptap"
import type { Transaction } from "@tiptap/pm/state"
import type { Editor } from "@tiptap/vue-3"
import { createCommentTargets, createCommentText } from "vite-hub/comments/anchor"
import type { DropComment } from "#shared/types"
import type { CommentedText, ViewerPopover } from "./useViewerAnnotations"

const BLOCK = /^(?:p|h[1-6]|ul|ol|li|blockquote|pre|table|tbody|tr|th|td)(?::nth-of-type\([1-9]\d*\))?$/
const QUOTE = {
  trim: true,
  rendered: true,
  skip: "style, script, annotation, mphantom, .ProseMirror-widget, .collaboration-carets__caret",
}
const HIGHLIGHTS = ["vh-comment", "vh-comment-resolved", "vh-comment-active", "vh-comment-draft"] as const

const show = (name: (typeof HIGHLIGHTS)[number], ranges: Range[]) => CSS.highlights.set(name, new Highlight(...ranges))
function clear() {
  for (const name of HIGHLIGHTS) CSS.highlights?.delete(name)
}
function rangeOf({ view }: Editor, from: number, to: number) {
  const range = document.createRange()
  const start = view.domAtPos(from, 1)
  const end = view.domAtPos(to, -1)
  range.setStart(start.node, start.offset)
  range.setEnd(end.node, end.offset)
  return range
}

export type EditorAnchors = Map<string, Pick<DropComment, "selector" | "quoteContext"> | null>

export function useEditorComments(
  editor: () => Editor | undefined,
  options: {
    comments: () => readonly DropComment[]
    open: () => ViewerPopover | null
    marked: () => boolean
    shownWhileHidden: () => readonly string[]
    place: (rect: DOMRect, id?: string) => void
    anchors: (selectors: EditorAnchors) => void
    unplaced: (ids: Set<string>) => void
  },
) {
  const text = createCommentText()
  const targets = createCommentTargets()
  function relative(from: number, to: number) {
    const current = editor()
    const sync = current && syncKey(current.state)?.getState(current.state)
    if (!sync) return
    const position = (at: number) => absolutePositionToRelativePosition(at, sync.type, sync.binding.mapping)
    return { start: position(from), end: position(to) }
  }
  type Position = { from: number; to: number; anchors?: ReturnType<typeof relative> }
  let draft: Position | undefined
  let found: { comment: DropComment; range: Range }[] = []
  const tracked = new Map<string, Position & { content: string; restore?: Position & { doc: Transaction["before"] } }>()

  function locate({ view }: Editor, exact: string, { prefix = "", suffix = "" } = {}, selector = "") {
    const path = selector.split(/\s*>\s*/)
    const article = path.indexOf("article")
    const blocks = path.slice(article + 1)
    const scoped = article >= 0 && blocks.length > 0 && blocks.every((part) => BLOCK.test(part))
    const block = scoped ? view.dom.querySelector<HTMLElement>(`:scope > ${blocks.join(" > ")}`) : null
    const anchor = { exact, prefix, suffix }
    const match = block
      ? text.locate(block, anchor, { ...QUOTE, fallback: view.dom })
      : text.locate(view.dom, anchor, QUOTE)
    return match && !match.ambiguous ? match.range : undefined
  }
  const openThread = () => {
    const open = options.open()
    return open?.type === "thread" ? open.id : undefined
  }
  function draftRange() {
    const current = editor()
    return current && draft && options.open()?.type === "new" ? rangeOf(current, draft.from, draft.to) : undefined
  }

  function place() {
    const id = openThread()
    const range = draftRange() ?? found.find(({ comment }) => comment.id === id)?.range
    if (range) options.place(range.getBoundingClientRect(), id)
  }
  function visible(comment: DropComment) {
    if (comment.resolved && comment.id !== openThread()) return false
    return options.marked() || options.shownWhileHidden().includes(comment.id)
  }
  function mark(publish = false) {
    const current = editor()
    if (!current || current.isDestroyed) return
    const quoted = options.comments().filter((comment) => comment.kind === "text" && comment.quote)
    const selectors: EditorAnchors = new Map()
    const { view } = current
    const content = (from: number, to: number) => view.state.doc.textBetween(from, to, " ", " ")
    found = quoted.flatMap((comment) => {
      const saved = tracked.get(comment.id)
      if (saved) {
        const { from, to } = saved
        if (from >= to || content(from, to) !== saved.content) {
          selectors.set(comment.id, null)
          return []
        }
        const range = rangeOf(current, from, to)
        if (publish && !comment.inheritedAnchor) {
          const { scope, selector } = scopeOf(view.dom, range)
          const { prefix, suffix } = text.capture(scope, range, { ...QUOTE, selectedText: comment.quote! })
          selectors.set(comment.id, { selector, quoteContext: { prefix, suffix } })
        }
        return [{ comment, range }]
      }
      if (comment.detached) return []
      let range: Range | undefined
      if (comment.inheritedAnchor) {
        const { prefix = "", suffix = "" } = comment.quoteContext ?? {}
        const match = text.locate(view.dom, { exact: comment.quote!, prefix, suffix }, QUOTE)
        if (!match || match.ambiguous || match.score < prefix.length + suffix.length) return []
        range = match.range
      } else range = locate(current, comment.quote!, comment.quoteContext, comment.selector)
      if (!range) return []
      const from = view.posAtDOM(range.startContainer, range.startOffset)
      const to = view.posAtDOM(range.endContainer, range.endOffset)
      tracked.set(comment.id, { from, to, anchors: relative(from, to), content: content(from, to) })
      return [{ comment, range }]
    })
    if (publish && selectors.size) options.anchors(selectors)
    options.unplaced(new Set(quoted.filter((one) => !found.some(({ comment }) => comment === one)).map(({ id }) => id)))
    place()
    if (!CSS.highlights) return
    const id = openThread()
    const writing = draftRange()
    const ranges = (pick: (comment: DropComment) => boolean) =>
      found.filter(({ comment }) => pick(comment)).map(({ range }) => range)
    show("vh-comment-active", id ? ranges((comment) => comment.id === id) : [])
    show("vh-comment-draft", writing ? [writing] : [])
    const marked = (resolved: boolean) =>
      ranges((comment) => comment.id !== id && visible(comment) && comment.resolved === resolved)
    show("vh-comment", marked(false))
    show("vh-comment-resolved", marked(true))
  }
  const markSoon = useDebounceFn(mark, 150)

  function moved({ transaction }: { transaction: Transaction }) {
    if (!transaction.docChanged) return
    const current = editor()
    const key = current && syncKey(current.state)
    const sync = key?.getState(current!.state)
    const change = key && transaction.getMeta(key)
    function mapped(item: Position) {
      if (change?.isChangeOrigin && item.anchors) {
        const resolve = (pos: typeof item.anchors.start) =>
          relativePositionToAbsolutePosition(sync.doc, sync.type, pos, sync.binding.mapping)
        const from = resolve(item.anchors.start)
        const to = resolve(item.anchors.end)
        return from === null || to === null ? { from: 0, to: 0 } : { from, to }
      }
      return { from: transaction.mapping.map(item.from, 1), to: transaction.mapping.map(item.to, -1) }
    }
    if (draft) {
      const { from, to } = mapped(draft)
      draft = { from, to, anchors: change?.isChangeOrigin || from >= to ? draft.anchors : relative(from, to) }
    }
    const undo = change?.isUndoRedoOperation || isHistoryTransaction(transaction)
    for (const item of tracked.values()) {
      if (undo && item.restore && transaction.doc.eq(item.restore.doc)) {
        item.from = item.restore.from
        item.to = item.restore.to
        item.anchors = relative(item.from, item.to)
        item.restore = undefined
        continue
      }
      const { from, to } = mapped(item)
      if (from >= to || transaction.doc.textBetween(from, to, " ", " ") !== item.content) {
        item.restore ??= { doc: transaction.before, from: item.from, to: item.to }
      } else {
        item.restore = undefined
        if (!change?.isChangeOrigin) item.anchors = relative(from, to)
      }
      item.from = from
      item.to = to
    }
    if (tracked.size && (!change?.isChangeOrigin || undo)) mark(true)
    else void markSoon()
  }
  watch(
    editor,
    (current, _, onCleanup) => {
      tracked.clear()
      found = []
      if (!current) return
      current.on("transaction", moved)
      onCleanup(() => {
        current.off("transaction", moved)
      })
    },
    { immediate: true },
  )
  watch([options.comments, options.marked, options.shownWhileHidden], () => mark(), { flush: "post" })
  watch(
    options.open,
    (open, before) => {
      mark()
      if (open || !before) return
      const at = draft?.to
      draft = undefined
      if (document.activeElement === document.body) editor()?.commands.focus(at)
    },
    { flush: "post" },
  )
  onMounted(mark)
  useEventListener(["scroll", "resize"], place, { capture: true, passive: true })
  onScopeDispose(clear)

  function selected(): CommentedText | undefined {
    const current = editor()
    if (!current || current.state.selection.empty) return
    return capture(current, current.state.selection)
  }
  function scopeOf(root: HTMLElement, range: Range) {
    const common = range.commonAncestorContainer
    let scope = common instanceof Element ? common : common.parentElement
    while (scope && scope !== root && !BLOCK.test(scope.localName)) scope = scope.parentElement
    const parts: string[] = []
    for (let node = scope; node && node !== root; node = node.parentElement) {
      if (!BLOCK.test(node.localName)) {
        scope = root
        parts.length = 0
        break
      }
      parts.unshift(targets.segment(node))
    }
    return { scope: scope ?? root, selector: ["article", ...parts].join(" > ") }
  }
  function capture(current: Editor, { from, to }: { from: number; to: number }) {
    if (from >= to) return
    const range = rangeOf(current, from, to)
    const { scope, selector } = scopeOf(current.view.dom, range)
    const { exact, prefix, suffix } = text.capture(scope, range, {
      ...QUOTE,
      selectedText: current.state.doc.textBetween(from, to, " ", " ").trim().replace(/\s+/g, " "),
      maxLength: 500,
    })
    if (!exact) return
    draft = { from, to, anchors: relative(from, to) }
    const { node } = current.view.domAtPos(from, 1)
    const block = node instanceof Element ? node : node.parentElement!
    return {
      quote: exact,
      quoteContext: { prefix, suffix },
      selector,
      label: targets.labelOf(block),
      rect: range.getBoundingClientRect(),
    }
  }
  function draftText() {
    const current = editor()
    if (current && draft) return capture(current, draft)
    const open = options.open()
    if (!current || open?.type !== "new" || !open.pending.quote) return
    const range = locate(current, open.pending.quote, open.pending.quoteContext, open.pending.selector)
    if (range)
      return capture(current, {
        from: current.view.posAtDOM(range.startContainer, range.startOffset),
        to: current.view.posAtDOM(range.endContainer, range.endOffset),
      })
  }
  function select({ quote, quoteContext, selector }: CommentedText) {
    const current = editor()
    const range = current && locate(current, quote, quoteContext, selector)
    if (!current || !range) return
    current.commands.setTextSelection({
      from: current.view.posAtDOM(range.startContainer, range.startOffset),
      to: current.view.posAtDOM(range.endContainer, range.endOffset),
    })
    return range.getBoundingClientRect()
  }
  function commentAt({ clientX: x, clientY: y }: MouseEvent) {
    return found.find(
      ({ comment, range }) =>
        visible(comment) &&
        Array.from(range.getClientRects()).some(
          (rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
        ),
    )?.comment
  }
  function reveal(id: string) {
    found
      .find(({ comment }) => comment.id === id)
      ?.range.startContainer.parentElement?.scrollIntoView({ block: "center" })
  }
  return { mark, selected, draftText, select, commentAt, reveal }
}
