import type { GrammarState } from "shiki/core"
import { Extension } from "@tiptap/core"
import type { Node as ProseMirrorNode, ResolvedPos } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { ReplaceStep } from "@tiptap/pm/transform"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { type CodeLanguage, codeLanguage, loadHighlighter } from "#shared/highlighter"

type Highlighter = Awaited<ReturnType<typeof loadHighlighter>>

const key = new PluginKey<DecorationSet>("codeHighlight")
const THEMES = { light: "github-light", dark: "github-dark" } as const

// doctor-disable-next-line nuxt/ssr/no-module-scope-request-state -- the live editor's, in the browser only; Shiki's grammars, not a request's data
let highlighter: Highlighter | undefined
const loaded = new Set<CodeLanguage>()
const loading = new Map<CodeLanguage, Promise<void>>()

async function prepare(lang: CodeLanguage) {
  try {
    highlighter = await loadHighlighter(lang, [THEMES.light, THEMES.dark])
    loaded.add(lang)
  } catch (error) {
    reportClientError("code-highlight", error)
  } finally {
    loading.delete(lang)
  }
}

type Span = { from: number; to: number; style: string }

type Prefix = { end: number; spans: Span[]; grammarState?: GrammarState }

const spansOf = new WeakMap<ProseMirrorNode, { lang: CodeLanguage; spans: Span[]; prefix?: Prefix }>()

function highlightCode(code: string, lang: CodeLanguage, { shiki, stringifyTokenStyle }: Highlighter, prefix?: Prefix) {
  const start = prefix?.end ?? 0
  const spans = prefix ? prefix.spans.slice() : []
  const { tokens, grammarState } = shiki.codeToTokens(code.slice(start), {
    lang,
    themes: THEMES,
    grammarState: prefix?.grammarState,
  })
  for (const line of tokens)
    for (const token of line) {
      const style = stringifyTokenStyle(token.htmlStyle ?? {})
      const from = start + token.offset
      if (style) spans.push({ from, to: from + token.content.length, style })
    }
  return { end: code.length, spans, grammarState }
}

function tokenSpans(node: ProseMirrorNode, lang: CodeLanguage, engine: Highlighter, edit?: ResolvedPos) {
  const cached = spansOf.get(node)
  if (cached?.lang === lang) return cached.spans
  const code = node.textContent
  let prefix = edit && spansOf.get(edit.parent)?.prefix
  if (edit && (!prefix || prefix.end > edit.parentOffset)) {
    const end = code.slice(0, edit.parentOffset).lastIndexOf("\n") + 1
    prefix = end ? highlightCode(code.slice(0, end), lang, engine) : undefined
  }
  const { spans } = highlightCode(code, lang, engine, prefix)
  spansOf.set(node, { lang, spans, prefix })
  return spans
}

export function decorate(doc: ProseMirrorNode, edit?: ResolvedPos): DecorationSet {
  if (!highlighter) return DecorationSet.empty
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return
    const lang = codeLanguage(node.attrs.language)
    if (lang && loaded.has(lang))
      for (const span of tokenSpans(node, lang, highlighter!, edit?.start() === pos + 1 ? edit : undefined))
        decorations.push(
          Decoration.inline(pos + 1 + span.from, pos + 1 + span.to, { class: "shiki-token", style: span.style }),
        )
    return false
  })
  return DecorationSet.create(doc, decorations)
}

export function prepareLanguage(lang: CodeLanguage) {
  const pending = loading.get(lang)
  if (pending) return pending
  const ready = prepare(lang)
  loading.set(lang, ready)
  return ready
}

export const CodeHighlight = Extension.create({
  name: "codeHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, { doc }) => decorate(doc),
          apply(tr, previous) {
            if (tr.getMeta(key)) return decorate(tr.doc)
            if (!tr.docChanged) return previous
            const [step] = tr.steps
            if (tr.steps.length === 1 && step instanceof ReplaceStep) {
              const from = tr.before.resolve(step.from)
              const content = step.slice.content
              if (
                from.sameParent(tr.before.resolve(step.to)) &&
                (!content.size || (content.childCount === 1 && content.firstChild?.isText))
              ) {
                if (from.parent.type.name === "paragraph") return previous.map(tr.mapping, tr.doc)
                if (from.parent.type.name === "codeBlock") return decorate(tr.doc, from)
              }
            }
            return decorate(tr.doc)
          },
        },
        props: { decorations: (state) => key.getState(state) },
        view(view) {
          const waiting = new Set<CodeLanguage>()
          const highlight = async (lang: CodeLanguage) => {
            waiting.add(lang)
            await prepareLanguage(lang)
            waiting.delete(lang)
            if (!view.isDestroyed && loaded.has(lang)) view.dispatch(view.state.tr.setMeta(key, true))
          }
          const load = () =>
            view.state.doc.descendants((node) => {
              if (node.type.name !== "codeBlock") return
              const lang = codeLanguage(node.attrs.language)
              if (lang && !loaded.has(lang) && !waiting.has(lang)) void highlight(lang)
              return false
            })
          load()
          return {
            update(current, previous) {
              if (current.state.doc !== previous.doc) load()
            },
          }
        },
      }),
    ]
  },
})
