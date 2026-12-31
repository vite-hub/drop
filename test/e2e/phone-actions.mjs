export async function openPhoneActions(page) {
  await page.locator("[data-phone-lip]").click()
  await page.getByRole("tab", { name: "Chat", selected: true }).waitFor()
  const name = new URL(page.url()).pathname === "/inbox" ? "Details" : "Tools"
  const actions = page.getByRole("tab", { name })
  if (await actions.isVisible()) await actions.click()
  else {
    await page.getByRole("button", { name: "Open tab" }).click()
    await page.getByRole("menuitem", { name }).click()
  }
  return page.locator(name === "Details" ? "[data-drop-details]" : "[data-phone-actions]")
}
