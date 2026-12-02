export async function isFramePng(image: Blob) {
  const signature = new Uint8Array(await image.slice(0, 8).arrayBuffer())
  return signature.length === 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => signature[index] === byte)
}

export function saveFramePng(image: Blob, name: string) {
  const url = URL.createObjectURL(image)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}
