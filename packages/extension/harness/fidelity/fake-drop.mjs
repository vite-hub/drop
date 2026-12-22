import { createServer } from "node:http"

export const EMAIL = "test@example.org"

export async function startFakeDrop() {
  const drop = { uploads: [] }
  const server = createServer(async (req, res) => {
    if (!req.url.startsWith("/api/")) {
      res.writeHead(200, {
        "content-type": "text/html",
        "set-cookie": "drop-session=S3CRET-drop; Path=/; HttpOnly; SameSite=Lax",
      })
      return res.end("<title>Drop</title><body style=margin:0>")
    }
    res.setHeader("content-type", "application/json")
    if (req.url === "/api/me") return res.end(JSON.stringify({ email: EMAIL }))
    if (req.url !== "/api/files/private") return res.writeHead(404).end()
    const request = new Request(drop.url + req.url, { method: "POST", headers: req.headers, body: req, duplex: "half" })
    drop.uploads.push(await (await request.formData()).get("file").text())
    res.end(JSON.stringify({ share: "private", page: `${drop.url}/d/copy` }))
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  drop.url = `http://127.0.0.1:${server.address().port}`
  drop.close = () => {
    server.close()
    server.closeAllConnections()
  }
  return drop
}
