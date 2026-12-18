// The review pill keeps Marker, Measure, Hide pins, All comments, Copy link and Open in Drop in its More menu.
export async function pickFromMenu(ui, item) {
  await ui.getByRole("button", { name: "More", exact: true }).click()
  await ui.locator(`[data-item=${item}]`).click()
}

export async function pinAction(ui, item) {
  await pickFromMenu(ui, "customize")
  await ui.locator(`[data-check="${item}"]`).check()
  await ui.locator("[data-close]").click()
}
