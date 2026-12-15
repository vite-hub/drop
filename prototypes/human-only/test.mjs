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
    viewport: mobile ? { width: 390, height: 844 } : { width: 920, height: 780 },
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
    return [".ProseMirror h1", ".ProseMirror p", ".vh-editor-suggestion-menu [role=option]"].map((selector) => [
      selector,
      contrast(selector),
    ])
  })
  for (const [selector, ratio] of values) assert.ok(ratio >= 4.5, `${selector} contrast was ${ratio}`)
}
async function create(page, touch) {
  const paragraph = page.locator(".ProseMirror > p").nth(1)
  if (touch) await paragraph.tap()
  else await paragraph.click()
  await page.keyboard.type("/human only")
  const option = page.getByRole("option", { name: /Human only/ })
  await option.waitFor()
  await checkContrast(page)
  if (touch) await option.tap()
  else await page.keyboard.press("Enter")
  const block = page.getByRole("group", { name: "Human only" })
  const help = block.getByRole("button", { name: "Quién puede editar" })
  assert.ok(await block.getByRole("button", { name: "Copiar prompt" }).isDisabled())
  assert.equal(await block.getByText("Human only", { exact: true }).count(), 0)
  assert.ok((await help.locator("svg").boundingBox()).width <= 16)
  const field = block.locator(".notes")
  assert.equal(await field.evaluate((el) => getComputedStyle(el, "::before").content), '"Escribe tu idea…"')
  const notes = await field.boundingBox()
  const button = await help.boundingBox()
  assert.ok(notes.x + notes.width <= button.x)
  assert.ok(Math.abs(notes.y + notes.height / 2 - button.y - button.height / 2) <= 2)
  if (touch) assert.ok(button.width >= 44 && button.height >= 44)
  await page.keyboard.type("Llegaremos tarde")
  assert.equal(await field.innerText(), "Llegaremos tarde")
  assert.equal(await block.locator(".actions").innerText(), "")
  assert.equal(await block.getByRole("button").count(), 3)
  assert.equal(await field.evaluate((el) => getComputedStyle(el, "::before").content), "none")
}
try {
  const page = await open(false)
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await create(page, false)
  const help = page.getByRole("button", { name: "Quién puede editar" })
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
  await page.getByText("Copiar prompt").click()
  await page.getByText("Copiado ✓").waitFor()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(prompt, await page.getByLabel("Prompt del bloque").inputValue())
  assert.ok(prompt.includes(url + "#" + (await page.locator(".human").getAttribute("id"))))
  assert.match(prompt, /Llegaremos tarde/)
  await page.getByLabel("Propuesta", { exact: true }).fill("Llegaremos de noche.")
  await page.getByText("Revisar propuesta").click()
  assert.equal(await page.locator(".notes").innerText(), "Llegaremos tarde")
  await page.getByText("Descartar propuesta").click()
  await page.waitForSelector(".ProseMirror:focus")
  await page.keyboard.type(".")
  const original = "Llegaremos tarde."
  assert.equal(await page.locator(".notes").innerText(), original)
  const role = page.getByLabel("Simular permisos")
  for (const name of ["Comentarista", "Lector", "Agente"]) {
    await page.getByRole("button", { name: /Prototipo/ }).click()
    await role.selectOption(name)
    assert.equal(await page.locator(".ProseMirror").getAttribute("contenteditable"), "false")
    await page.locator(".notes").click()
    await page.keyboard.type("x")
    await page.keyboard.press("Control+z")
    assert.equal(await page.locator(".notes").innerText(), original)
    assert.equal(await page.getByLabel("Opciones de Human only").count(), 0)
    assert.equal(await page.getByText("Copiar prompt").count(), 0)
    if (name !== "Agente") assert.equal(await page.getByLabel("Propuesta").count(), 0)
  }
  await page.getByLabel("Propuesta").fill("Llegaremos al anochecer.")
  await page.getByText("Añadir propuesta").click()
  assert.equal(await page.getByText("Reemplazar mi texto").count(), 0)
  assert.equal(await page.locator(".notes").innerText(), original)
  await page.getByRole("button", { name: /Prototipo/ }).click()
  await role.selectOption("Autor")
  await page.getByText("Reemplazar mi texto").click()
  await page.locator(".ProseMirror > p", { hasText: "Llegaremos al anochecer." }).waitFor()
  assert.equal(await page.locator(".human").count(), 0)
  await page.getByText(/^Historial \(/).click()
  const history = await page.locator("dialog[open]").innerText()
  for (const value of [original, "Propuesta descartada", "Propuesta incorporada", "Llegaremos al anochecer."])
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
  assert.deepEqual(images, [840, 840])
  await page.getByText("Cerrar", { exact: true }).filter({ visible: true }).click()
  assert.equal(await page.locator("dialog[open]").count(), 0)
  const pointer = await open(false)
  await pointer.locator(".ProseMirror > p").nth(1).click()
  await pointer.keyboard.type("/human only")
  await pointer.getByRole("option", { name: /Human only/ }).click()
  await pointer.keyboard.type("Por el puerto")
  assert.equal(await pointer.locator(".actions").innerText(), "")
  await pointer.getByLabel("Opciones de Human only").click()
  await pointer.getByText("Pegar respuesta del agente…").click()
  await pointer.locator("textarea:focus").waitFor()
  await pointer.getByLabel("Propuesta").fill("Pasaremos por el puerto.")
  const switchRole = async (name) => {
    await pointer.getByRole("button", { name: /Prototipo/ }).click()
    await pointer.getByLabel("Simular permisos").selectOption(name)
  }
  await switchRole("Agente")
  assert.equal(await pointer.getByLabel("Propuesta").inputValue(), "")
  await pointer.getByLabel("Propuesta").fill("Otra propuesta.")
  await pointer.getByText("Añadir propuesta").click()
  await switchRole("Autor")
  await pointer.getByText("Descartar propuesta").click()
  assert.equal(await pointer.getByLabel("Propuesta").inputValue(), "Pasaremos por el puerto.")
  await pointer.getByText("Revisar propuesta").click()
  await pointer.locator(".proposal strong:focus").waitFor()
  await pointer.keyboard.press("Tab")
  await pointer.locator(".primary:focus").waitFor()
  assert.equal(await pointer.locator(".notes").innerText(), "Por el puerto")
  assert.equal(await pointer.locator(".proposal p").innerText(), "Pasaremos por el puerto.")
  await pointer.close()
  const mobile = await open(true)
  await create(mobile, true)
  await mobile.getByRole("button", { name: "Quién puede editar" }).tap()
  await mobile.getByRole("tooltip").waitFor()
  await mobile.locator(".notes").tap()
  await mobile.getByRole("button", { name: "Copiar prompt" }).tap()
  await mobile.getByLabel("Propuesta", { exact: true }).fill("Nos retrasaremos.")
  await mobile.locator(".notes").tap()
  await mobile.keyboard.type("!")
  await mobile.getByText("Revisar propuesta").tap()
  await mobile.locator(".proposal strong:focus").waitFor()
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const current = await mobile.locator(".notes").innerText()
  assert.ok(await mobile.getByText("Reemplazar mi texto").isDisabled())
  await mobile.getByLabel("Opciones de Human only").tap()
  await mobile.getByRole("button", { name: /Quitar Human only/ }).tap()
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
