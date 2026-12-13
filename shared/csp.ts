export const DROP_PAGE_ROUTES = ["/drops", "/drops/**", "/d/**", "/inbox"]

export const isDropPage = (path: string) =>
  path === "/drops" || path === "/inbox" || path.startsWith("/drops/") || path.startsWith("/d/")
