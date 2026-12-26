export function dropGridStep(key: string, list: HTMLElement | null) {
  if (key === "ArrowRight") return 1
  if (key === "ArrowLeft") return -1
  if (key !== "ArrowDown" && key !== "ArrowUp") return 0
  const first = list?.querySelector<HTMLElement>("ul[data-grid] > li")
  let columns = 1
  if (first) {
    const top = first.offsetTop
    let card = first.nextElementSibling
    while (card instanceof HTMLElement && card.offsetTop === top) {
      columns++
      card = card.nextElementSibling
    }
  }
  return key === "ArrowDown" ? columns : -columns
}
