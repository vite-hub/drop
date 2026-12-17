import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { chromium } from "playwright"

const theme = await readFile(new URL("../../shared/theme.css", import.meta.url), "utf8")
const html = await readFile(new URL("dist/index.html", import.meta.url), "utf8")
assert.doesNotMatch(html, /--background\s*:/, "A custom palette disables Drop's theme injection")
const url = process.env.REVIEW_URL || "https://drop.test/d/example"
const browser = await chromium.launch()
const errors = []
async function open(mobile) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 780 },
    hasTouch: mobile,
    permissions: ["clipboard-read", "clipboard-write"],
  })
  page.on("pageerror", (error) => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await page.route(url, (r) =>
    r.fulfill({
      contentType: "text/html; charset=utf-8",
      body: html.replace("<head>", () => `<head><style>${theme}</style>`),
    }),
  )
  await page.goto(url)
  return page
}
async function checkContrast(page) {
  const values = await page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d")
    function luminance() {
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (byte) => {
        const c = byte / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    function contrast(selector) {
      const el = document.querySelector(selector)
      const layers = []
      for (let node = el; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor)
      ctx.clearRect(0, 0, 1, 1)
      for (const color of layers) {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
      }
      const bg = luminance()
      ctx.fillStyle = getComputedStyle(el).color
      ctx.fillRect(0, 0, 1, 1)
      const fg = luminance()
      return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)
    }
    return [
      ".ProseMirror h1",
      ".ProseMirror p",
      ".vh-editor-suggestion-menu [role=option]",
      '[data-slot="editor-suggestion-description"]',
    ].map((selector) => [selector, contrast(selector)])
  })
  for (const [selector, ratio] of values) assert.ok(ratio >= 4.5, `${selector} contrast was ${ratio}`)
}
async function create(page, touch) {
  const paragraph = page.locator(".ProseMirror > p").nth(1)
  if (touch) await paragraph.tap()
  else await paragraph.click()
  await page.keyboard.type("/hu")
  const option = page.getByRole("option", { name: /Human only/ })
  await option.waitFor()
  assert.ok(await option.locator("svg path").isVisible())
  assert.ok((await option.boundingBox()).height >= 44)
  assert.equal(await option.getAttribute("aria-selected"), "true")
  assert.notEqual(
    await page.locator(".vh-editor-suggestion-menu").evaluate((el) => getComputedStyle(el).boxShadow),
    "none",
  )
  await checkContrast(page)
  await page.keyboard.type("man only")
  if (touch) await option.tap()
  else await page.keyboard.press("Enter")
  const block = page.getByRole("group", { name: "Human only" })
  const field = block.locator(".notes")
  assert.equal(await field.evaluate((el) => getComputedStyle(el, "::before").content), '"Escribe tu idea…"')
  const buttons = block.getByRole("button")
  assert.equal(await buttons.count(), 0)
  const empty = await field.boundingBox()
  await page.keyboard.type("a")
  assert.equal(await buttons.count(), 2)
  await page.keyboard.press("Backspace")
  assert.equal(await buttons.count(), 0)
  await page.keyboard.type("Llegaremos tarde")
  assert.equal(await buttons.count(), 2)
  const copy = block.getByRole("button", { name: "Copiar prompt" })
  const promote = block.getByRole("button", { name: "Promover mi texto" })
  for (const action of [copy, promote]) {
    assert.ok(await action.locator("svg").isVisible())
    assert.ok(
      await action.evaluate((el) => {
        const style = getComputedStyle(el)
        return style.borderStyle === "solid" && style.borderColor !== "rgba(0, 0, 0, 0)"
      }),
    )
  }
  assert.equal(await copy.innerText(), "")
  const tab = await block.getByRole("note").boundingBox()
  const notes = await field.boundingBox()
  assert.deepEqual(notes, empty)
  assert.ok(Math.abs(tab.y - notes.y - notes.height) <= 1)
  const button = await copy.boundingBox()
  const next = await promote.boundingBox()
  assert.equal(button.y, next.y)
  assert.equal(button.height, next.height)
  assert.equal(button.x + button.width, next.x)
  assert.equal(await promote.evaluate((el) => getComputedStyle(el).borderLeftWidth), "0px")
  assert.ok(next.x + next.width <= page.viewportSize().width)
  if (touch) {
    assert.ok(button.y >= tab.y + tab.height)
    assert.ok(button.height >= 44 && button.width >= 44)
  } else {
    const column = await page.locator(".ProseMirror").boundingBox()
    assert.ok(column.x + column.width < button.x)
    assert.ok(Math.abs(notes.y + notes.height / 2 - button.y - button.height / 2) <= 2)
  }
  assert.equal(await field.innerText(), "Llegaremos tarde")
  assert.equal(await block.locator(".proposal").count(), 0)
  assert.equal(await field.evaluate((el) => getComputedStyle(el, "::before").content), "none")
}
async function switchRole(page, name) {
  await page.getByRole("button", { name: /Prototipo/ }).click()
  await page.getByLabel("Simular permisos").selectOption(name)
}
async function propose(page, body) {
  await switchRole(page, "Agente")
  assert.equal(await page.getByText("Añadir propuesta").count(), 0)
  await page.getByLabel("Tu propuesta").fill(body)
  await page.getByText("Añadir propuesta").click()
  await page.locator(".proposal strong:focus").waitFor()
  await switchRole(page, "Autor")
}
try {
  const page = await open(false)
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await create(page, false)
  const help = page.getByRole("note")
  const tip = page.getByRole("tooltip")
  await help.hover()
  await tip.waitFor()
  await page.mouse.move(0, 0)
  await help.focus()
  await tip.waitFor()
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  await help.click()
  await tip.waitFor()
  assert.match(await tip.innerText(), /Solo el autor edita el original/)
  await page.mouse.move(0, 0)
  await page.keyboard.press("Escape")
  const copy = page.getByRole("button", { name: "Copiar prompt" })
  await copy.focus()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "Copiar prompt")
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  await copy.hover()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "Copiar prompt")
  const before = await copy.boundingBox()
  await copy.click()
  await page.getByText("Copiado").waitFor()
  assert.deepEqual(await page.locator(".copy").boundingBox(), before)
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  assert.doesNotMatch(prompt, /pegar/i)
  assert.match(prompt, /actualiza solo tu propuesta/)
  assert.equal(await page.locator(".human textarea, .human details").count(), 0)
  assert.equal(await page.locator(".proposal").count(), 0)
  assert.ok(prompt.includes(url + "#" + (await page.locator(".human").getAttribute("id"))))
  assert.ok(prompt.includes("dentro.\n```\nLlegaremos tarde\n```\n\nSi no tienes acceso"))
  await propose(page, "Llegaremos de noche.")
  assert.equal(await page.locator(".notes").innerText(), "Llegaremos tarde")
  await page.getByText("Descartar propuesta").click()
  await page.waitForSelector(".ProseMirror:focus")
  await page.keyboard.type(".")
  const original = "Llegaremos tarde."
  assert.equal(await page.locator(".notes").innerText(), original)
  for (const name of ["Comentarista", "Lector", "Agente"]) {
    await switchRole(page, name)
    assert.equal(await page.locator(".ProseMirror").getAttribute("contenteditable"), "false")
    await page.locator(".notes").click()
    await page.keyboard.type("x")
    await page.keyboard.press("Control+z")
    assert.equal(await page.locator(".notes").innerText(), original)
    assert.equal(await page.getByText("Promover mi texto").count(), 0)
    assert.equal(await page.getByText("Copiar prompt").count(), 0)
    if (name !== "Agente") assert.equal(await page.getByLabel("Tu propuesta").count(), 0)
  }
  await page.getByLabel("Tu propuesta").fill("Llegaremos al anochecer.")
  await page.getByText("Añadir propuesta").click()
  assert.equal(await page.getByText("Promover propuesta").count(), 0)
  assert.equal(await page.locator(".notes").innerText(), original)
  await switchRole(page, "Autor")
  const humanAction = await page.getByText("Promover mi texto").boundingBox()
  const proposal = page.getByRole("button", { name: "Promover propuesta" })
  assert.ok(await proposal.locator("svg").isVisible())
  const proposalAction = await proposal.boundingBox()
  assert.equal(proposalAction.x, humanAction.x)
  assert.ok(proposalAction.y > humanAction.y)
  await proposal.click()
  await page.locator(".ProseMirror > p", { hasText: "Llegaremos al anochecer." }).waitFor()
  assert.equal(await page.locator(".human").count(), 0)
  await page.getByText(/^Historial \(/).click()
  const history = await page.locator("dialog[open]").innerText()
  for (const value of [
    original,
    "Propuesta descartada",
    "Propuesta promovida al documento",
    "Llegaremos al anochecer.",
  ])
    assert.ok(history.includes(value))
  await page.getByText("Cerrar", { exact: true }).filter({ visible: true }).click()
  await page.getByText("Antes y después").click()
  const images = await page.locator("dialog[open] img").evaluateAll(async (imgs) =>
    Promise.all(
      imgs.map(async (img) => {
        await img.decode()
        return img.naturalWidth
      }),
    ),
  )
  assert.deepEqual(images, [840, 1020])
  await page.getByText("Cerrar", { exact: true }).filter({ visible: true }).click()
  assert.equal(await page.locator("dialog[open]").count(), 0)
  const pointer = await open(false)
  await pointer.locator(".ProseMirror > p").nth(1).click()
  await pointer.keyboard.type("/human only")
  await pointer.getByRole("option", { name: /Human only/ }).click()
  await pointer.keyboard.type("Por el puerto")
  assert.equal(await pointer.locator(".proposal").count(), 0)
  await switchRole(pointer, "Agente")
  await pointer.getByLabel("Tu propuesta").fill("Pasaremos por el puerto.")
  await pointer.getByText("Añadir propuesta").click()
  await pointer.getByText("Editar propuesta").click()
  await pointer.locator("textarea:focus").waitFor()
  assert.equal(await pointer.getByLabel("Tu propuesta").inputValue(), "Pasaremos por el puerto.")
  await pointer.getByLabel("Tu propuesta").fill("Cruzaremos el puerto.")
  await pointer.getByText("Guardar cambios").click()
  await pointer.locator(".proposal strong:focus").waitFor()
  assert.equal(await pointer.locator(".notes").innerText(), "Por el puerto")
  await switchRole(pointer, "Autor")
  assert.equal(await pointer.locator(".proposal p").innerText(), "Cruzaremos el puerto.")
  assert.equal(await pointer.locator(".human textarea").count(), 0)
  await pointer.getByRole("button", { name: /Historial/ }).click()
  const revisions = await pointer.locator("dialog[open]").innerText()
  assert.ok(revisions.includes("Pasaremos por el puerto.") && revisions.includes("Cruzaremos el puerto."))
  await pointer.close()
  const mobile = await open(true)
  await create(mobile, true)
  const tab = mobile.getByRole("note")
  await tab.evaluate((el) => el.addEventListener("mousedown", (event) => event.preventDefault(), { once: true }))
  await tab.tap()
  await mobile.getByRole("tooltip").waitFor()
  await mobile.locator(".notes").tap()
  await mobile.getByRole("tooltip").waitFor({ state: "hidden" })
  await mobile.getByRole("button", { name: "Copiar prompt" }).tap()
  await mobile.getByRole("tooltip", { name: "Copiado" }).waitFor()
  assert.equal(await mobile.locator(".proposal").count(), 0)
  await propose(mobile, "Nos retrasaremos.")
  await mobile.locator(".notes").tap()
  await mobile.keyboard.type("!")
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const current = await mobile.locator(".notes").innerText()
  assert.equal(await mobile.getByText("Promover propuesta").count(), 0)
  assert.ok(await mobile.getByText("Descartar propuesta").isVisible())
  await mobile.getByRole("button", { name: /Promover mi texto/ }).tap()
  assert.equal(await mobile.locator(".human").count(), 0)
  assert.ok((await mobile.locator(".ProseMirror > p").allInnerTexts()).includes(current))
  await mobile.getByRole("button", { name: /Prototipo/ }).tap()
  await mobile.getByText("Insertar ejemplo").tap()
  await mobile.getByText("Propuesta de ejemplo").waitFor()
  assert.ok((await mobile.locator(".notes").innerText()).includes("anochezca"))
  assert.ok(
    (await mobile.locator(".ProseMirror > p").allInnerTexts()).includes("El sábado haremos la ruta de la costa."),
  )
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
