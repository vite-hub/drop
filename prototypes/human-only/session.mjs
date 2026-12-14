import { reactive, computed } from "vue"

export const session = reactive({ role: "Autor", history: [], replies: {}, message: "" })
export const author = computed(() => session.role === "Autor")
export const example = "Quiero llegar antes de que anochezca. ¿Dónde dejamos el coche?"
export const proposal = "Podemos aparcar junto al puerto y caminar hasta la casa."

export function record(id, action, original, reply) {
  session.history.unshift({ id, action, original, reply })
  session.message = action
}

export function promptFor(id, text, title) {
  const page = __REVIEW_URL__ || (parent === window ? location.href : document.referrer)
  const link = page.split(/[?#]/)[0]
  return `Lee el bloque Human only #${id} en «${title}» (${link}#${id}) y ten en cuenta sus comentarios. Es una idea en bruto. Propón una redacción debajo del bloque, en una respuesta separada. No edites ni resuelvas el bloque, no sustituyas mi texto y no publiques cambios. Yo decidiré si lo incorporo o seguimos iterando.

Texto humano de esta prueba
${text}

Es un prototipo local. Devuélveme solo la propuesta para pegarla debajo.`
}
