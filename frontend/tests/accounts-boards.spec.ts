import { expect, test } from "@playwright/test";

test("registers, manages private boards, and changes password", async ({ page }) => {
  const username = `alice-${Date.now()}`;
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Username").fill("invalid username");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  expect(await page.getByLabel("Username").evaluate(
    (element) => (element as HTMLInputElement).validity.valid
  )).toBe(false);
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
  const selector = page.getByLabel("Board", { exact: true });
  const firstId = await selector.inputValue();
  await page.getByLabel("Board name").fill("Second project");
  await page.getByRole("button", { name: "Create board" }).click();
  await expect(selector).not.toHaveValue(firstId);
  const secondId = await selector.inputValue();
  await page.getByLabel("Column title").first().fill("Second backlog");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await selector.selectOption(firstId);
  await expect(page.getByLabel("Column title").first()).toHaveValue("Backlog");
  await selector.selectOption(secondId);
  await expect(page.getByLabel("Column title").first()).toHaveValue("Second backlog");
  await page.reload();
  await selector.selectOption(secondId);
  await expect(page.getByLabel("Column title").first()).toHaveValue("Second backlog");

  const other = await page.request.post("/api/auth/register", {
    data: { username: `bob-${Date.now()}`, password: "password123" },
  });
  expect(other.status()).toBe(201);
  const otherToken = (await other.json()).access_token;
  const inaccessible = await page.request.get("/api/board", {
    headers: { Authorization: `Bearer ${otherToken}`, "X-Board-Id": secondId },
  });
  expect(inaccessible.status()).toBe(404);

  await page.getByLabel("Board name").fill("Renamed project");
  await page.getByRole("button", { name: "Rename board" }).click();
  await expect(selector.locator("option:checked")).toHaveText("Renamed project");
  await page.getByRole("button", { name: "Change password" }).click();
  await page.getByLabel("Current password").fill("password123");
  await page.getByLabel("New password").fill("new-password");
  await page.getByRole("button", { name: "Save password" }).click();
  await expect(page.getByText(/Password changed/)).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete board" }).click();
  await expect(selector).toHaveValue(firstId);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill("new-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
  await expect(selector.locator("option")).toHaveCount(1);
});
