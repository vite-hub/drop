import { Extension } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { stringifyTokenStyle } from "shiki/core"
import { type CodeLanguage, codeLanguage, loadHighlighter } from "#shared/highlighter"

type Highlighter = Awaited<ReturnType<typeof loadHighlighter>>["shiki"]

const key = new PluginKey<DecorationSet>("codeHighlight")
const THEMES = { light: "github-light", dark: "github-dark" } as const

// doctor-disable-next-line nuxt/ssr/no-module-scope-request-state -- the live editor's, in the browser only; Shiki's grammars, not a request's data
let highlighter: Highlighter | undefined
const loaded = new Set<CodeLanguage>()
const loading = new Set<CodeLanguage>()

async function prepare(lang: CodeLanguage) {
  try {
    highlighter = (await loadHighlighter(lang, [THEMES.light, THEMES.dark])).shiki
    loaded.add(lang)
    loading.delete(lang)
  } catch (error) {
    reportClientError("code-highlight", error)
  }
}

type Span = { from: number; to: number; style: string }

const spansOf = new WeakMap<ProseMirrorNode, { lang: CodeLanguage; spans: Span[] }>()

function tokenSpans(node: ProseMirrorNode, lang: CodeLanguage, shiki: Highlighter) {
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

export const prepareLanguage = prepare

export const CodeHighlight = Extension.create({
  name: "codeHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key,
        state: {
          init: (_, { doc }) => decorate(doc),
          apply: (tr, previous) => (tr.docChanged || tr.getMeta(key) ? decorate(tr.doc) : previous),
        },
        props: { decorations: (state) => key.getState(state) },
        view(view) {
          const load = () =>
            view.state.doc.descendants((node) => {
              if (node.type.name !== "codeBlock") return
              const lang = codeLanguage(node.attrs.language)
              if (lang && !loaded.has(lang) && !loading.has(lang)) {
                loading.add(lang)
                void prepare(lang).then(() => !view.isDestroyed && view.dispatch(view.state.tr.setMeta(key, true)))
              }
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
