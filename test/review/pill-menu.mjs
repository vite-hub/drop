// The review pill keeps Marker, Measure, All comments, Related links and Copy link in its More menu.
export async function pickFromMenu(ui, item) {
  await ui.getByRole("button", { name: "More", exact: true }).click()
  await ui.locator(`[data-item=${item}]`).click()
}
