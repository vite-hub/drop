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
import { author, session, example, proposal, record } from "./session.mjs"
import before from "./before.webp"
import after from "./after.webp"

const historyDialog = ref()
const comparison = ref()
const settings = ref()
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
  editorProps: { attributes: { lang: "es", spellcheck: "false" } },
  extensions: [
    ComarkKit,
    human,
    Placeholder.configure({
      showOnlyCurrent: false,
      placeholder: "Escribe /human only y pulsa Intro",
    }),
  ],
  content: `<h1>Escapada al norte</h1>
     <p>Salimos el viernes después de comer.</p>
     <p></p>
     <p>El sábado haremos la ruta de la costa.</p>
     <h2>De la playa al faro</h2>
     <p>La marea baja a las diez. Podemos cruzar por la arena a la ida y volver por el sendero de los acantilados.</p>
     <ul><li><p><strong>09:30</strong> · Desayuno en el puerto</p></li><li><p><strong>10:00</strong> · Salida desde la playa</p></li><li><p><strong>13:30</strong> · Mesa para cuatro en el mirador</p></li></ul>
     <h2>Antes de salir</h2>
     <p>Llevar los chubasqueros y descargar el mapa. A partir de la cala apenas hay cobertura.</p>`,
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
  settings.value.hidePopover()
  const { doc } = editor.state
  let target = doc.content.size
  doc.forEach((block, offset) => {
    if (typeof target === "number" && block.type.name === "paragraph" && !block.content.size)
      target = { from: offset, to: offset + block.nodeSize }
  })
  const id = newId()
  const inserted = editor
    .chain()
    .focus()
    .insertContentAt(target, {
      type: "humanOnly",
      attrs: { id },
      content: [{ type: "paragraph", content: [{ type: "text", text: example }] }],
    })
    .run()
  if (inserted) {
    session.replies[id] = { original: example, body: proposal, example: true }
    record(id, "Ejemplo insertado", example, proposal)
    document.getElementById(id)?.scrollIntoView({ block: "nearest" })
  }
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
  <main>
    <nav class="review" aria-label="Revisión">
      <Button variant="ghost" popovertarget="v-human-only-settings" class="options">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5" />
        </svg>
        Prototipo · {{ session.role }}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </Button>
      <Button variant="ghost" @click="comparison.showModal()">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <path d="M12 4v16" />
        </svg>
        Antes y después
      </Button>
      <Button variant="ghost" class="history" @click="historyDialog.showModal()">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v5h5M3 9a9 9 0 1 1 0 6M12 7v5l3 2" /></svg>
        <span>Historial ({{ session.history.length }})</span>
      </Button>
    </nav>
    <div popover id="v-human-only-settings" ref="settings">
      <label
        >Simular permisos
        <select v-model="session.role" @change="settings.hidePopover()">
          <option>Autor</option>
          <option>Agente</option>
          <option>Comentarista</option>
          <option>Lector</option>
        </select>
      </label>
      <template v-if="author">
        <p>
          Escribe <kbd>/human only</kbd> en una línea vacía. Para probar cómo llega una propuesta, cambia a Agente y
          escribe debajo. Vuelve a Autor para decidir qué texto pasa al documento.
        </p>
        <Button variant="outline" @click="insertExample">Insertar ejemplo con propuesta</Button>
      </template>
      <p v-else-if="session.role === 'Agente'">
        Puedes escribir y revisar tu propuesta debajo del texto del autor. Solo el autor puede promoverla.
      </p>
      <p v-else>Solo lectura. Usa los comentarios de Drop para dejar tu opinión.</p>
      <p class="notice">
        Esta prueba simula los permisos y el agente. Copiar el prompt no envía nada. Al recargar se borran el texto y el
        historial.
      </p>
    </div>
    <article class="vh-markdown-editor typeset comark-typeset" data-slot="markdown-editor">
      <EditorView
        :editor="editor"
        typeset
        :toolbar="{ items: toolbarItems }"
        :menu="{
          items: [
            {
              kind: 'humanOnly',
              label: 'Human only',
              icon: 'i-lucide-pencil',
              class: 'human-option',
              description: 'Tú editas. El agente sugiere.',
            },
            ...menuItems,
          ],
        }"
      >
        <template #handle><EditorDragHandle v-if="author" :editor="editor" /></template>
      </EditorView>
    </article>
    <div class="announcement" role="status">{{ session.message }}</div>
  </main>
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
