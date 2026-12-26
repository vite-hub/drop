import { Extension } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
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

const spansOf = new WeakMap<ProseMirrorNode, { lang: CodeLanguage; spans: Span[] }>()

function tokenSpans(node: ProseMirrorNode, lang: CodeLanguage, { shiki, stringifyTokenStyle }: Highlighter) {
  const cached = spansOf.get(node)
  if (cached?.lang === lang) return cached.spans
  const spans: Span[] = []
  for (const line of shiki.codeToTokens(node.textContent, { lang, themes: THEMES }).tokens)
    for (const token of line) {
      const style = stringifyTokenStyle(token.htmlStyle ?? {})
      if (style) spans.push({ from: token.offset, to: token.offset + token.content.length, style })
    }
  spansOf.set(node, { lang, spans })
  return spans
}

export function decorate(doc: ProseMirrorNode): DecorationSet {
  if (!highlighter) return DecorationSet.empty
  const decorations: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return
    const lang = codeLanguage(node.attrs.language)
    if (lang && loaded.has(lang))
      for (const span of tokenSpans(node, lang, highlighter!))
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
      new Plugin({
        key,
        state: {
          init: (_, { doc }) => decorate(doc),
          apply(tr, previous) {
            if (tr.getMeta(key)) return decorate(tr.doc)
            if (!tr.docChanged) return previous
            const [step] = tr.steps
            if (tr.steps.length === 1 && step instanceof ReplaceStep) {
              const start = tr.before.resolve(step.from)
              const { content } = step.slice
              const textOnly = !content.size || (content.childCount === 1 && content.firstChild?.isText)
              if (
                textOnly &&
                start.parent.isTextblock &&
                start.parent.type.name !== "codeBlock" &&
                step.to <= start.end()
              )
                return previous.map(tr.mapping, tr.doc)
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
