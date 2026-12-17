import { expect, test, type Page } from "@playwright/test";
import { initialData } from "../src/lib/kanban";

const signIn = async (page: Page) => {
  await page.goto("/");
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
};

test("imports an old tab board into an untouched server board", async ({ page }) => {
  const legacy = structuredClone(initialData);
  legacy.columns[0].title = "Imported Backlog";
  await page.addInitScript((board) => {
    if (!sessionStorage.getItem("legacy-test-initialized")) {
      sessionStorage.setItem("pm-kanban-board-v1", JSON.stringify(board));
      sessionStorage.setItem("legacy-test-initialized", "true");
    }
  }, legacy);
  await signIn(page);
  await expect(page.getByLabel("Column title").first()).toHaveValue("Imported Backlog");
  await page.reload();
  await expect(page.getByLabel("Column title").first()).toHaveValue("Imported Backlog");
  expect(await page.evaluate(() => sessionStorage.getItem("pm-kanban-board-v1"))).toBeNull();
});

test("requires valid credentials, restores the tab session, and signs out", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Sign in to your board" })
  ).toBeVisible();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(0);

  await page.getByLabel("Username").fill("wrong");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByText("Incorrect username or password.", { exact: true })
  ).toBeVisible();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(0);

  await page.getByLabel("Username").fill("user");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
  const backlogTitle = page.getByLabel("Column title").first();
  await backlogTitle.fill("Updated Backlog");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
  await expect(page.getByLabel("Column title").first()).toHaveValue(
    "Updated Backlog"
  );

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to your board" })
  ).toBeVisible();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(0);

  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Column title").first()).toHaveValue(
    "Updated Backlog"
  );
});

test("loads the kanban board", async ({ page }) => {
  await signIn(page);
  const response = await page.goto("/");
  expect(response?.headers()["content-type"]).toContain("text/html");
  await expect(page.getByRole("heading", { name: "Kanban Studio" })).toBeVisible();
  await expect(page.locator('[data-testid^="column-"]')).toHaveCount(5);

  const health = await page.request.get("/api/health");
  await expect(health).toBeOK();
  expect(await health.json()).toEqual({ status: "ok" });
});

test("adapts the board layout to wide, medium and narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await signIn(page);
  const board = page.getByRole("region", { name: "Kanban board" });
  const columns = board.locator('[data-testid^="column-"]');
  for (const [width, columnsPerRow] of [
    [1920, 5], [1200, 4], [900, 3], [640, 2], [540, 1],
    [320, 1], [640, 2], [900, 3], [1200, 4], [1920, 5],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    const dimensions = await board.evaluate((element) => ({
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(dimensions.scrollWidth).toBe(dimensions.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const boxes = await columns.evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      })
    );
    for (let i = 0; i < boxes.length; i++) {
      expect(boxes[i].width).toBeGreaterThanOrEqual(250);
      expect(boxes[i].x + boxes[i].width).toBeLessThanOrEqual(width);
      if (i % columnsPerRow === 0) {
        expect(boxes[i].x).toBeCloseTo(boxes[0].x, 0);
        if (i > 0) expect(boxes[i].y).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height);
      } else {
        expect(boxes[i].y).toBeCloseTo(boxes[i - 1].y, 0);
        expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x);
      }
    }
  }

  await page.setViewportSize({ width: 320, height: 844 });
  const firstColumn = columns.first();
  await firstColumn.getByRole("button", { name: "Add a card" }).click();
  await firstColumn.getByLabel("Card title").fill("Mobile card");
  await firstColumn.getByRole("button", { name: "Add card", exact: true }).click();
  const card = firstColumn.locator('[data-testid^="card-"]').filter({ hasText: "Mobile card" });
  await card.getByLabel("Move Mobile card to column").selectOption({ index: 1 });
  const movedCard = columns.nth(1).locator('[data-testid^="card-"]').filter({ hasText: "Mobile card" });
  await expect(movedCard).toBeVisible();
  await movedCard.getByRole("button", { name: "Delete Mobile card" }).click();
  await expect(movedCard).toHaveCount(0);
});

test("AI chat displays a controlled reply and applies its board update", async ({
  page,
}) => {
  const updatedBoard = structuredClone(initialData);
  updatedBoard.columns[0].title = "AI Prioritized";
  await page.route("**/api/ai/chat", async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      question: "Rename the first column.",
      history: [],
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        assistant_text: "I renamed the first column.",
        board: updatedBoard,
        revision: 1,
      }),
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: "Open AI assistant" }).click();
  await page
    .getByLabel("Message AI assistant")
    .fill("Rename the first column.");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(page.getByText("I renamed the first column.")).toBeVisible();
  await expect(page.getByLabel("Column title").first()).toHaveValue(
    "AI Prioritized"
  );
});

test("refreshes the board and keeps the AI question after a revision conflict", async ({
  page,
}) => {
  await signIn(page);
  const token = await page.evaluate(() =>
    sessionStorage.getItem("pm-kanban-token")
  );
  if (!token) throw new Error("The browser session token is missing.");

  const currentResponse = await page.request.get("/api/board", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const current = await currentResponse.json();
  current.board.columns[0].title = "Changed in another tab";
  const saveResponse = await page.request.put("/api/board", {
    headers: {
      Authorization: `Bearer ${token}`,
      "X-Board-Revision": String(current.revision),
    },
    data: current.board,
  });
  expect(saveResponse.ok()).toBe(true);

  await page.route("**/api/ai/chat", (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ detail: "The board was changed elsewhere." }),
    })
  );
  await page.getByRole("button", { name: "Open AI assistant" }).click();
  const question = page.getByLabel("Message AI assistant");
  await question.fill("Keep this request after reload.");
  await page.getByRole("button", { name: "Send" }).click();

  await expect(
    page.getByLabel("Conversation").getByRole("alert")
  ).toContainText(
    "The current board has been reloaded"
  );
  await expect(page.getByLabel("Column title").first()).toHaveValue(
    "Changed in another tab"
  );
  await expect(question).toHaveValue("Keep this request after reload.");
});

test("adds a card to a column", async ({ page }) => {
  await signIn(page);
  const firstColumn = page.locator('[data-testid^="column-"]').first();
  await firstColumn.getByRole("button", { name: /add a card/i }).click();
  await firstColumn.getByPlaceholder("Card title").fill("Playwright card");
  await firstColumn.getByPlaceholder("Details").fill("Added via e2e.");
  await firstColumn.getByRole("button", { name: /add card/i }).click();
  await expect(
    firstColumn.getByRole("heading", { name: "Playwright card" })
  ).toBeVisible();
  const card = firstColumn.locator('[data-testid^="card-"]').filter({ hasText: "Playwright card" });
  await card.getByRole("button", { name: "Edit Playwright card", exact: true }).click();
  await firstColumn.getByLabel("Card title").fill("Edited card");
  await firstColumn.getByLabel("Details").fill("Saved details");
  await firstColumn.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await page.reload();
  await expect(
    firstColumn.getByRole("heading", { name: "Edited card" })
  ).toBeVisible();
  await expect(firstColumn.getByText("Saved details")).toBeVisible();
  await firstColumn.getByRole("button", { name: "Delete Edited card" }).click();
  await expect(firstColumn.getByRole("heading", { name: "Edited card" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await page.reload();
  await expect(firstColumn.getByRole("heading", { name: "Edited card" })).toHaveCount(0);
});

test("keeps a moved card after signing out and in", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1400 });
  await signIn(page);
  const card = page.getByTestId("column-col-backlog").getByTestId("card-card-1");
  const targetColumn = page.getByTestId("column-col-review");
  const cardBox = await card.getByRole("button", { name: "Drag Align roadmap themes" }).boundingBox();
  const columnBox = await targetColumn.boundingBox();
  if (!cardBox || !columnBox) {
    throw new Error("Unable to resolve drag coordinates.");
  }
  expect(columnBox.y).toBeGreaterThan(cardBox.y);

  await page.mouse.move(
    cardBox.x + cardBox.width / 2,
    cardBox.y + cardBox.height / 2
  );
  await page.mouse.down();
  await page.mouse.move(
    columnBox.x + columnBox.width / 2,
    columnBox.y + 120,
    { steps: 12 }
  );
  await page.mouse.up();
  await expect(targetColumn.getByTestId("card-card-1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByLabel("Username").fill("user");
  await page.getByLabel("Password").fill("password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(targetColumn.getByTestId("card-card-1")).toBeVisible();

  const context = page.context();
  await page.close();
  const newTab = await context.newPage();
  await signIn(newTab);
  await expect(
    newTab.getByTestId("column-col-review").getByTestId("card-card-1")
  ).toBeVisible();
});

test("moves a card between columns with the keyboard", async ({ page }) => {
  await signIn(page);
  const card = page.getByTestId("column-col-backlog").getByTestId("card-card-2");
  const moveColumn = card.getByLabel("Move Gather customer signals to column");
  await moveColumn.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const target = page.getByTestId("column-col-discovery");
  await expect(target.getByTestId("card-card-2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeEnabled();
  await page.reload();
  await expect(
    page.getByTestId("column-col-discovery").getByTestId("card-card-2")
  ).toBeVisible();
});
