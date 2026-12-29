export async function openPhoneActions(page) {
  await page.locator("[data-phone-lip]").click()
  await page.getByRole("tab", { name: "Chat", selected: true }).waitFor()
  const actions = page.getByRole("tab", { name: "Actions" })
  if (await actions.isVisible()) await actions.click()
  else {
    await page.getByRole("button", { name: "Open tab" }).click()
    await page.getByRole("menuitem", { name: "Actions" }).click()
  }
  return page.locator("[data-phone-actions]")
}
