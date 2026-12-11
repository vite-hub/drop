export function prependToHead(html: string, snippet: string): string {
  if (/<head(\s[^>]*)?>/i.test(html)) return html.replace(/<head(\s[^>]*)?>/i, (match) => match + snippet)
  const doctype = html.match(/^\s*<!doctype[^>]*>/i)?.[0] ?? ""
  return doctype + snippet + html.slice(doctype.length)
}
