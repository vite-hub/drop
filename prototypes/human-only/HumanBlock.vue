<script setup>
import { computed, ref, nextTick } from "vue"
import { useTimeoutFn } from "@vueuse/core"
import { NodeViewWrapper, NodeViewContent, nodeViewProps } from "@tiptap/vue-3"
import Button from "../../app/components/ui/Button.vue"
import { author, session, record, promptFor } from "./session.mjs"

const props = defineProps(nodeViewProps)
const id = props.node.attrs.id
const text = computed(() =>
  props.node
    .textBetween(0, props.node.content.size, "\n", (node) => (node.type.name === "hardBreak" ? "\n" : node.textContent))
    .trim(),
)
const reply = computed(() => session.replies[id])
const stale = computed(() => reply.value && reply.value.original !== text.value)
const options = ref()
const proposalTitle = ref()
const prompt = ref("")
const source = ref("")
const help = ref(false)
const dismissed = ref(false)
const drafts = ref({ Autor: "", Agente: "" })
const copied = ref(false)
const message = ref("")
const { start: clearFeedback } = useTimeoutFn(
  () => {
    copied.value = false
  },
  2600,
  { immediate: false },
)

async function copyPrompt() {
  if (!author.value || !text.value) return
  message.value = ""
  source.value = text.value
  prompt.value = promptFor(id, text.value, props.editor.state.doc.firstChild.textContent)
  try {
    if (parent === window) await navigator.clipboard.writeText(prompt.value)
    else
      parent.postMessage(
        { __drop: true, type: "copy", text: prompt.value },
        new URL(__REVIEW_URL__ || document.referrer).origin,
      )
    copied.value = true
    record(id, "Prompt preparado", text.value)
    clearFeedback()
  } catch {
    message.value = "Selecciona el prompt para copiarlo manualmente."
  }
}
async function suggest(value) {
  if (!(author.value || session.role === "Agente") || !text.value) return
  session.replies[id] = { original: author.value ? source.value : text.value, body: value.trim() }
  record(id, "Propuesta recibida", reply.value.original, value.trim())
  drafts.value[session.role] = ""
  if (author.value) {
    source.value = ""
    prompt.value = ""
    copied.value = false
  }
  await nextTick()
  proposalTitle.value.focus()
}
function focusNotes() {
  props.editor.commands.focus(props.getPos() + props.node.nodeSize - 2)
}
function cancelReply() {
  drafts.value.Autor = ""
  source.value = ""
  prompt.value = ""
  copied.value = false
  focusNotes()
}
function discardProposal() {
  if (!author.value) return
  record(id, "Propuesta descartada", text.value, reply.value.body)
  delete session.replies[id]
  focusNotes()
}
function resolve(useReply) {
  if (!author.value || !props.editor.isEditable || !text.value || (useReply && stale.value)) return
  const start = props.getPos()
  const content = useReply
    ? reply.value.body
        .split("\n")
        .map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] }))
    : props.node.toJSON().content
  const original = text.value
  const answer = reply.value?.body
  if (
    props.editor
      .chain()
      .focus()
      .insertContentAt({ from: start, to: start + props.node.nodeSize }, content)
      .run()
  ) {
    record(id, useReply ? "Propuesta incorporada" : "Human only eliminado · texto conservado", original, answer)
  }
}
async function pasteReply() {
  options.value.hidePopover()
  source.value = text.value
  await nextTick()
  document.getElementById(id + "-reply")?.focus()
}
</script>
<template>
  <NodeViewWrapper :id="id" class="human" role="group" aria-label="Human only">
    <div class="top" contenteditable="false">
      <span
        class="help"
        @pointerenter="dismissed = false"
        @focusin="dismissed = false"
        @focusout="help = false"
        @keydown.esc.prevent.stop="
          dismissed = true;
          help = false
        "
      >
        <button
          type="button"
          aria-label="Quién puede editar"
          :aria-describedby="id + '-tip'"
          @click="
            dismissed = help;
            help = !help
          "
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="1.25"
            stroke-linecap="round"
          >
            <circle cx="8" cy="8" r="6.5" />
            <path d="M6.3 6.1a1.75 1.75 0 1 1 2.6 1.66C8.16 8.18 8 8.5 8 9.1M8 11.4v.05" />
          </svg>
        </button>
        <span role="tooltip" :id="id + '-tip'" :class="{ pinned: help, dismissed }"
          >El agente puede leer este bloque y sugerir texto debajo. Solo el autor puede editarlo. Al quitar Human only,
          el texto queda en el documento.</span
        >
      </span>
      <Button
        v-if="author && !reply && !drafts.Autor"
        class="copy"
        variant="ghost"
        size="xs"
        :disabled="!text"
        @click="copyPrompt"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 16 16"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path v-if="copied" d="m3 8 3 3 7-7" />
          <g v-else>
            <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.6" />
            <path d="M3 10H2.8A1.3 1.3 0 0 1 1.5 8.7V3a1.5 1.5 0 0 1 1.5-1.5h5.7A1.3 1.3 0 0 1 10 2.8V3" />
          </g>
        </svg>
        <span>{{ copied ? "Copiado ✓" : "Copiar prompt" }}</span>
      </Button>
      <template v-if="author">
        <Button class="more" variant="ghost" :popovertarget="id + '-options'" aria-label="Opciones de Human only">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
            <circle v-for="x in [3, 8, 13]" :key="x" :cx="x" cy="8" r="1.25" />
          </svg>
        </Button>
        <div popover :id="id + '-options'" class="block-options" ref="options">
          <Button v-if="!reply && !source" variant="ghost" :disabled="!text" @click="pasteReply"
            >Pegar respuesta del agente…</Button
          >
          <Button variant="ghost" :disabled="!text" @click="resolve(false)">
            Quitar Human only
            <small>Conserva lo escrito como texto normal.</small>
          </Button>
        </div>
      </template>
    </div>
    <NodeViewContent class="notes" :class="{ 'is-empty': author && !text }" data-placeholder="Escribe tu idea…" />
    <div contenteditable="false" class="actions">
      <section v-if="reply" class="proposal">
        <strong ref="proposalTitle" tabindex="-1">{{
          reply.example ? "Propuesta de ejemplo" : "Propuesta del agente"
        }}</strong>
        <p>{{ reply.body }}</p>
        <small v-if="stale">Tu texto ha cambiado. Descarta esta propuesta para pedir otra.</small>
        <small v-else-if="author"
          >Al reemplazar tu texto se quita Human only. El original se guarda en el historial.</small
        >
        <div v-if="author" class="row">
          <Button class="primary" :disabled="stale" @click="resolve(true)">Reemplazar mi texto</Button>
          <Button variant="ghost" @click="discardProposal">Descartar propuesta</Button>
        </div>
      </section>
      <section v-else-if="text && ((author && source) || session.role === 'Agente')" class="proposal">
        <template v-if="author && prompt">
          <small>{{ message || "Pega el prompt en el chat del agente para pedirle una propuesta." }}</small>
          <details :open="!!message">
            <summary>Ver prompt</summary>
            <textarea readonly aria-label="Prompt del bloque" :value="prompt" @focus="$event.target.select()" />
          </details>
        </template>
        <textarea
          :id="id + '-reply'"
          v-model="drafts[session.role]"
          rows="1"
          :placeholder="author ? 'Pega aquí la respuesta del agente…' : 'Escribe una propuesta…'"
          aria-label="Propuesta"
        />
        <div class="row">
          <Button v-if="drafts[session.role].trim()" variant="outline" @click="suggest(drafts[session.role])">{{
            author ? "Revisar propuesta" : "Añadir propuesta"
          }}</Button>
          <Button v-if="author" variant="ghost" @click="cancelReply">Cancelar</Button>
        </div>
      </section>
    </div>
  </NodeViewWrapper>
</template>
