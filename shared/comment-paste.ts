export function readCommentPaste(
  data: { files: { length: number }; getData: (type: string) => string },
  findUrls: (text: string, type: "url") => { start: number }[],
): string | undefined {
  const text = data.getData("text/plain")
  if (data.files.length || !text.trim() || data.getData("text/uri-list")) return
  if (/<(?:a\s[^>]*\bhref\s*=|img\b)/i.test(data.getData("text/html"))) return
  if (/\b(?:[a-z][a-z\d+.-]*:\/\/|www\.|mailto:|tel:|sms:)\S/i.test(text)) return
  if (/\[[^\]\n]*\]\s*(?:\([^\n)]*\)|\[[^\]\n]*\])|<[^<>\s@]+@[^<>\s@]+>/u.test(text)) return
  const explicitPathPrefix = /(?:^|[\s("'\x60[{<])\.{1,2}\/[^\s"'\x60()[\]{}<>,;]*$/u
  if (findUrls(text, "url").some(({ start }) => !explicitPathPrefix.test(text.slice(0, start)))) return
  return text
}
