<script setup>
import { computed, ref, nextTick } from "vue"
import { useTimeoutFn } from "@vueuse/core"
import { NodeViewWrapper, NodeViewContent, nodeViewProps } from "@tiptap/vue-3"
import Button from "../../app/components/ui/Button.vue"
import { author, session, record, proposal, promptFor } from "./session.mjs"

const props = defineProps(nodeViewProps)
const id = props.node.attrs.id
const text = computed(() =>
  props.node
    .textBetween(0, props.node.content.size, "\n", (node) => (node.type.name === "hardBreak" ? "\n" : node.textContent))
    .trim(),
)
const reply = computed(() => session.replies[id])
const stale = computed(() => reply.value && reply.value.original !== text.value)
const prompt = computed(() => promptFor(id, text.value, props.editor.state.doc.firstChild.textContent))
const help = ref(false)
const dismissed = ref(false)
const manual = ref("")
const copied = ref(false)
const showPrompt = ref(false)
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
  showPrompt.value = true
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
function suggest(value) {
  if (!(author.value || session.role === "Agente") || !text.value || !value.trim()) return
  session.replies[id] = { original: text.value, body: value.trim() }
  record(id, "Propuesta recibida", text.value, value.trim())
  manual.value = ""
  showPrompt.value = false
}
function iterate() {
  if (!author.value) return
  record(id, "Seguir iterando", text.value, reply.value.body)
  delete session.replies[id]
  props.editor.commands.focus(props.getPos() + props.node.nodeSize - 2)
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
    record(id, useReply ? "Propuesta incorporada" : "Texto original incorporado", original, answer)
  }
}
async function pasteReply() {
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
          >El agente puede leer este bloque y sugerir texto debajo. Solo el autor puede editarlo o resolverlo.</span
        >
      </span>
      <Button v-if="author" class="copy" variant="ghost" size="xs" :disabled="!text" @click="copyPrompt">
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
        <span>{{ copied ? "Copiado ✓" : "Copy to prompt" }}</span>
      </Button>
    </div>
    <NodeViewContent class="notes" :class="{ 'is-empty': author && !text }" data-placeholder="Escribe tu idea…" />
    <div contenteditable="false" class="actions">
      <template v-if="author && showPrompt">
        <details open>
          <summary>Prompt del bloque #{{ id.slice(-8) }}</summary>
          <textarea readonly aria-label="Prompt del bloque" :value="prompt" @focus="$event.target.select()" />
          <span role="status">{{ message }}</span>
        </details>
      </template>
      <section v-if="reply" class="proposal">
        <strong>Propuesta del agente</strong>
        <p>{{ reply.body }}</p>
        <small v-if="stale">El texto original ha cambiado. Pide otra propuesta antes de incorporar.</small>
        <div v-if="author" class="row">
          <Button class="primary" :disabled="stale" @click="resolve(true)">Incorporar propuesta</Button>
          <Button variant="outline" @click="iterate">Seguir iterando</Button>
          <Button variant="ghost" :disabled="!text" @click="resolve(false)">Usar mi texto</Button>
        </div>
      </section>
      <template v-else-if="text && (author || session.role === 'Agente')">
        <div v-if="author" class="row">
          <Button variant="ghost" @click="suggest(proposal)">Ver respuesta de ejemplo</Button>
          <Button variant="ghost" @click="resolve(false)">Usar mi texto</Button>
        </div>
        <details :open="session.role === 'Agente'" @toggle="$event.target.open && author && pasteReply()">
          <summary>{{ author ? "Pegar una respuesta" : "Responder debajo" }}</summary>
          <textarea :id="id + '-reply'" v-model="manual" placeholder="Escribe una propuesta…" aria-label="Propuesta" />
          <Button variant="outline" :disabled="!manual.trim()" @click="suggest(manual)">Añadir propuesta</Button>
        </details>
      </template>
    </div>
  </NodeViewWrapper>
</template>
