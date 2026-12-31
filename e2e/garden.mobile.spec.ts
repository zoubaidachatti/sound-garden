import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

test("plant a flower on a phone-sized touch viewport and start its loop", async ({ page }) => {
  await page.goto("/");

  const canvas = page.locator('[data-testid="garden-canvas"] canvas');
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter the garden" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to daylight" }).tap();
  await expect(page.getByRole("button", { name: "Switch to night" })).toBeVisible();
  await page.getByRole("button", { name: "Switch to night" }).tap();

  // Plant through a touch event, then start audio from the user's gesture.
  await canvas.tap({ position: { x: 195, y: 430 } });
  await expect(page.getByText("1/12")).toBeVisible();
  const liveStatus = page.locator('[aria-live="polite"]');
  await expect(liveStatus).toHaveText(/Bell flower planted on loop step \d+\. 1 plant in the garden\./);
  const plantStatus = await liveStatus.textContent();
  const targetStep = Number(plantStatus?.match(/step (\d+)\./)?.[1]);
  expect(targetStep).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Enter the garden" }).tap();
  await expect(page.getByRole("button", { name: "Garden is playing" })).toBeVisible();
  await expect(page.getByTestId("loop-step")).toHaveText(`Loop step ${targetStep} / 32`, {
    timeout: 30_000,
  });
  await expect(liveStatus).toHaveText(`Bell flower played on loop step ${targetStep}.`, {
    timeout: 30_000,
  });

  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
    canvasWidth: document.querySelector("canvas")?.clientWidth,
  }));
  expect(dimensions.width).toBe(390);
  expect(dimensions.height).toBe(844);
  expect(dimensions.canvasWidth).toBe(390);
});

test("plant and hear the reed pad from the selected seed", async ({ page }) => {
  page.on("pageerror", (error) => console.error("Browser page error:", error.message));
  page.on("console", (message) => {
    if (message.type() === "error") console.error("Browser console error:", message.text());
  });
  await page.goto("/");

  await page.getByRole("button", { name: "Select Reed seed" }).tap();
  const canvas = page.locator('[data-testid="garden-canvas"] canvas');
  await expect(canvas).toBeVisible();
  await canvas.tap({ position: { x: 195, y: 430 } });

  const liveStatus = page.locator('[aria-live="polite"]');
  await expect(liveStatus).toHaveText(/Reed planted on loop step \d+\. 1 plant in the garden\./);
  const targetStep = Number((await liveStatus.textContent())?.match(/step (\d+)\./)?.[1]);
  expect(targetStep).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Enter the garden" }).tap();
  await expect(page.getByRole("button", { name: "Garden is playing" })).toBeVisible();
  await expect(page.getByTestId("loop-step")).not.toHaveText("Loop waiting", {
    timeout: 5_000,
  });
  await expect(page.getByTestId("loop-step")).toHaveText(`Loop step ${targetStep} / 32`, {
    timeout: 30_000,
  });
  await expect(liveStatus).toHaveText(`Reed played on loop step ${targetStep}.`, {
    timeout: 30_000,
  });
});
