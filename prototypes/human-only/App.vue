<script setup>
import { onBeforeUnmount, provide, ref, shallowRef, watch } from "vue"
import { Node } from "@tiptap/core"
import { Editor, VueNodeViewRenderer } from "@tiptap/vue-3"
import { Placeholder } from "@tiptap/extension-placeholder"
import { ComarkKit } from "comark-ui/editor"
import {
  EditorView,
  EditorDragHandle,
  useMarkdownEditor,
  editorHandlersKey,
  createEditorHandlers,
} from "@vite-hub/ui/editor"
import Button from "../../app/components/ui/Button.vue"
import HumanBlock from "./HumanBlock.vue"
import { author, session, example } from "./session.mjs"
import before from "./before.webp"
import after from "./after.webp"

const historyDialog = ref()
const comparison = ref()
const human = Node.create({
  name: "humanOnly",
  group: "block",
  content: "paragraph+",
  isolating: true,
  defining: true,
  addAttributes: () => ({ id: { default: null } }),
  renderHTML: ({ HTMLAttributes }) => ["section", HTMLAttributes, 0],
  addNodeView: () => VueNodeViewRenderer(HumanBlock),
})
const editor = new Editor({
  extensions: [
    ComarkKit,
    human,
    Placeholder.configure({
      showOnlyCurrent: false,
      placeholder: "Escribe /human only y pulsa Intro",
    }),
  ],
  content:
    "<h1>Escapada al norte</h1><p>Salimos el viernes después de comer.</p><p></p><p>El sábado haremos la ruta de la costa.</p>",
})
onBeforeUnmount(() => editor.destroy())
watch(author, (allowed) => editor.setEditable(allowed, false), { flush: "sync" })
const { toolbarItems, menuItems } = useMarkdownEditor(ref(""), { editor })
const newId = () => "v-human-only-" + crypto.randomUUID().slice(0, 8)
function wrap(current) {
  return current.chain().focus().wrapIn("humanOnly", { id: newId() })
}
function insertExample() {
  if (!author.value) return
  const { doc } = editor.state
  let target = doc.content.size
  doc.forEach((block, offset) => {
    if (typeof target === "number" && block.type.name === "paragraph" && !block.content.size)
      target = { from: offset, to: offset + block.nodeSize }
  })
  editor
    .chain()
    .focus()
    .insertContentAt(target, {
      type: "humanOnly",
      attrs: { id: newId() },
      content: [{ type: "paragraph", content: [{ type: "text", text: example }] }],
    })
    .run()
}
provide(
  editorHandlersKey,
  shallowRef({
    ...createEditorHandlers(),
    humanOnly: { isActive: () => false, canExecute: () => author.value, execute: wrap },
  }),
)
</script>
<template>
  <header class="review">
    <div><strong>Human only</strong><span>Prototipo</span></div>
    <nav aria-label="Revisión">
      <Button variant="ghost" @click="comparison.showModal()">Antes y después</Button>
      <Button variant="ghost" @click="historyDialog.showModal()">Historial ({{ session.history.length }})</Button>
      <select aria-label="Simular permisos" v-model="session.role">
        <option>Autor</option>
        <option>Agente</option>
        <option>Comentarista</option>
        <option>Lector</option>
      </select>
    </nav>
  </header>
  <main class="vh-markdown-editor" :class="{ reading: !author }">
    <EditorView
      :editor="editor"
      typeset
      :toolbar="{ items: toolbarItems }"
      :menu="{
        items: [{ kind: 'humanOnly', label: 'Human only', description: 'Solo tú puedes editarlo' }, ...menuItems],
      }"
    >
      <template #handle><EditorDragHandle v-if="author" :editor="editor" /></template>
    </EditorView>
  </main>
  <footer>
    <div v-if="author" class="guide">
      <p>
        En una línea vacía, escribe <kbd>/human only</kbd> y elige <strong>Human only</strong>. Escribe tu idea y copia
        el prompt.
      </p>
      <Button variant="outline" @click="insertExample">Insertar ejemplo</Button>
    </div>
    <p v-else-if="session.role === 'Agente'">
      Puedes leer el documento y dejar una propuesta debajo de cada bloque. Vuelve a Autor para decidir.
    </p>
    <p v-else>Solo lectura en el editor. Para comentar el prototipo, usa los comentarios de Drop.</p>
    <p class="notice">
      Los permisos y las respuestas de ejemplo son simulados. El texto y el historial de esta prueba se pierden al
      recargar.
    </p>
    <p role="status">{{ session.message }}</p>
  </footer>
  <dialog ref="historyDialog" aria-labelledby="v-human-only-history">
    <form method="dialog">
      <h2 id="v-human-only-history">Historial de esta prueba</h2>
      <Button variant="ghost" type="submit">Cerrar</Button>
    </form>
    <p v-if="!session.history.length">Aquí se guardarán el texto original, las propuestas y tus decisiones.</p>
    <article v-for="(entry, index) of session.history" :key="session.history.length - index">
      <strong>{{ entry.action }}</strong> <small>#{{ entry.id.slice(-8) }}</small>
      <p>{{ entry.original }}</p>
      <blockquote v-if="entry.reply">{{ entry.reply }}</blockquote>
    </article>
  </dialog>
  <dialog ref="comparison" class="compare" aria-labelledby="v-human-only-compare">
    <form method="dialog">
      <h2 id="v-human-only-compare">El mismo documento</h2>
      <Button variant="ghost" type="submit">Cerrar</Button>
    </form>
    <figure>
      <figcaption>Antes · Draft</figcaption>
      <div class="capture old">
        <img
          :src="before"
          alt="El borrador se añade al pulsar un párrafo en modo Draft. La propuesta incluye Use, Edit y Use notes."
        />
      </div>
    </figure>
    <figure>
      <figcaption>Después · /human only</figcaption>
      <div class="capture new">
        <img
          :src="after"
          alt="El bloque humano se crea escribiendo. La propuesta aparece debajo y el autor decide qué incorporar."
        />
      </div>
    </figure>
  </dialog>
</template>
