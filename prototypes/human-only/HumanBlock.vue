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
const proposalTitle = ref()
const editing = ref(false)
const draft = ref("")
const help = ref(false)
const dismissed = ref(false)
const feedback = ref("")
const { start: clearFeedback } = useTimeoutFn(
  () => {
    feedback.value = ""
  },
  2600,
  { immediate: false },
)

async function copyPrompt() {
  if (!author.value || !text.value) return
  const prompt = promptFor(id, text.value, props.editor.state.doc.firstChild.textContent)
  try {
    if (parent === window) await navigator.clipboard.writeText(prompt)
    else
      parent.postMessage(
        { __drop: true, type: "copy", text: prompt },
        new URL(__REVIEW_URL__ || document.referrer).origin,
      )
    feedback.value = "Copiado ✓"
    record(id, "Prompt preparado", text.value)
  } catch {
    feedback.value = "Error al copiar"
  }
  clearFeedback()
}
async function editProposal() {
  draft.value = reply.value.body
  editing.value = true
  await nextTick()
  document.getElementById(id + "-reply").focus()
}
async function saveProposal() {
  if (session.role !== "Agente") return
  const body = draft.value.trim()
  record(id, reply.value ? "Propuesta actualizada" : "Propuesta recibida", text.value, body)
  session.replies[id] = { original: text.value, body }
  draft.value = ""
  editing.value = false
  await nextTick()
  proposalTitle.value.focus()
}
function discardProposal() {
  if (!author.value) return
  record(id, "Propuesta descartada", text.value, reply.value.body)
  delete session.replies[id]
  props.editor.commands.focus(props.getPos() + props.node.nodeSize - 2)
}
function promote(useReply) {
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
    record(
      id,
      useReply ? "Propuesta promovida al documento" : "Texto original promovido al documento",
      original,
      answer,
    )
  }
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
          >El agente puede leer el texto del autor y editar solo su propuesta debajo. Solo el autor decide qué pasa al
          documento.</span
        >
      </span>
      <Button v-if="author && !reply" class="copy" variant="ghost" size="xs" :disabled="!text" @click="copyPrompt">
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
          <path v-if="feedback === 'Copiado ✓'" d="m3 8 3 3 7-7" />
          <g v-else>
            <rect x="5.5" y="5.5" width="8.5" height="8.5" rx="1.6" />
            <path d="M3 10H2.8A1.3 1.3 0 0 1 1.5 8.7V3a1.5 1.5 0 0 1 1.5-1.5h5.7A1.3 1.3 0 0 1 10 2.8V3" />
          </g>
        </svg>
        <span>{{ feedback || "Copiar prompt" }}</span>
      </Button>
      <template v-if="author">
        <Button class="more" variant="ghost" :popovertarget="id + '-options'" aria-label="Opciones de Human only">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">
            <circle v-for="x in [3, 8, 13]" :key="x" :cx="x" cy="8" r="1.25" />
          </svg>
        </Button>
        <div popover :id="id + '-options'" class="block-options">
          <Button variant="ghost" :disabled="!text" @click="promote(false)">
            Promover mi texto
            <small>Pasa al documento con su formato.</small>
          </Button>
        </div>
      </template>
    </div>
    <NodeViewContent class="notes" :class="{ 'is-empty': author && !text }" data-placeholder="Escribe tu idea…" />
    <div contenteditable="false" class="actions">
      <section v-if="session.role === 'Agente' && text && (!reply || editing)" class="proposal">
        <label :for="id + '-reply'">Tu propuesta</label>
        <textarea :id="id + '-reply'" v-model="draft" placeholder="Escribe una propuesta…" />
        <div class="row">
          <Button variant="outline" :disabled="!draft.trim()" @click="saveProposal">
            {{ reply ? "Guardar cambios" : "Añadir propuesta" }}
          </Button>
          <Button v-if="reply" variant="ghost" @click="editing = false">Cancelar</Button>
        </div>
      </section>
      <section v-else-if="reply" class="proposal">
        <strong ref="proposalTitle" tabindex="-1">{{
          reply.example ? "Propuesta de ejemplo" : "Propuesta del agente"
        }}</strong>
        <p>{{ reply.body }}</p>
        <small v-if="stale">El texto original ha cambiado desde esta propuesta.</small>
        <small v-else-if="author"
          >Si promueves la propuesta, pasará al documento y tu texto quedará en el historial.</small
        >
        <div v-if="author" class="row">
          <Button class="primary" :disabled="stale" @click="promote(true)">Promover propuesta</Button>
          <Button variant="ghost" @click="discardProposal">Descartar propuesta</Button>
        </div>
        <Button v-else-if="session.role === 'Agente'" variant="outline" @click="editProposal">Editar propuesta</Button>
      </section>
    </div>
  </NodeViewWrapper>
</template>
