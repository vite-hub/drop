import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { H3Event } from "vite-hub/server"
import { checkDropAccess } from "../../server/utils/drop-access.ts"

const UUID = "11111111-1111-4111-8111-111111111111"

test("checkDropAccess sets sandbox CSP on all raw and non-viewer /f/ blobs including html and xml", async () => {
  for (const path of [
    `/f/${UUID}.xml`,
    `/f/${UUID}.xsl`,
    `/f/${UUID}.svg`,
    `/f/${UUID}.xhtml`,
    `/f/${UUID}.html`,
    `/f/${UUID}.htm`,
    `/f/${UUID}.html?raw`,
    `/f/${UUID}.md?raw`,
    `/f/${UUID}.bin`,
  ]) {
    const event = new H3Event(new Request(`https://drop.example${path}`))
    await checkDropAccess(event)
    assert.equal(event.res.headers.get("Content-Security-Policy"), "sandbox", path)
  }

  // Rendered Markdown viewer paths get their dedicated CSP from 1.markdown-documents.ts,
  // and PDFs stay viewable in the browser's built-in PDF viewer unless requested with ?raw.
  // HTML/HTM viewer paths still start with sandbox here and 1.markdown-documents.ts replaces it
  // with HTML_CONTENT_SECURITY_POLICY only when rendering the viewer landing page.
  for (const path of [`/f/${UUID}.md`, `/f/${UUID}.markdown`, `/f/${UUID}.pdf`]) {
    const event = new H3Event(new Request(`https://drop.example${path}`))
    await checkDropAccess(event)
    assert.equal(event.res.headers.get("Content-Security-Policy"), null, path)
  }
  const rawPdf = new H3Event(new Request(`https://drop.example/f/${UUID}.pdf?raw`))
  await checkDropAccess(rawPdf)
  assert.equal(rawPdf.res.headers.get("Content-Security-Policy"), "sandbox")
})
