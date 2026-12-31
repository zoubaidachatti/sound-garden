import { expect, test } from "@playwright/test";

test.use({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
});

async function chooseClassicLoop(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Use classic loop" }).tap();
}

test("plant a flower on a phone-sized touch viewport and start its loop", async ({ page }) => {
  await page.goto("/");
  await chooseClassicLoop(page);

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
  await chooseClassicLoop(page);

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

test("a full mixed garden stays responsive and plays within the voice cap", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/");
  await chooseClassicLoop(page);

  const canvas = page.locator('[data-testid="garden-canvas"] canvas');
  await expect(canvas).toBeVisible();
  const seeds = [
    "Bell flower",
    "Reed",
    "Mushroom",
    "Grass tuft",
  ] as const;

  const plantAtCenter = async () => {
    await canvas.click({ position: { x: 195, y: 430 }, force: true });
  };

  for (const seed of seeds) {
    await page.getByRole("button", { name: `Select ${seed} seed` }).evaluate((button) => {
      (button as HTMLButtonElement).click();
    });
    await plantAtCenter();
  }
  await page.getByRole("button", { name: "Select Bell flower seed" }).evaluate((button) => {
    (button as HTMLButtonElement).click();
  });
  for (let index = seeds.length; index < 12; index += 1) {
    await plantAtCenter();
  }
  const plantCount = page.getByText(/^\d+\/12$/);
  for (let retry = 0; retry < 3; retry += 1) {
    const count = Number((await plantCount.textContent())?.split("/")[0]);
    if (count === 12) break;
    await plantAtCenter();
  }
  await expect(plantCount).toHaveText("12/12");

  const renderedFrames = await page.evaluate(() => new Promise<number>((resolve) => {
    let frames = 0;
    const startedAt = performance.now();
    const countFrame = (now: number) => {
      frames += 1;
      if (now - startedAt >= 1_500) {
        resolve(frames);
      } else {
        requestAnimationFrame(countFrame);
      }
    };
    requestAnimationFrame(countFrame);
  }));
  expect(renderedFrames).toBeGreaterThan(30);

  const liveStatus = page.locator('[aria-live="polite"]');
  await page.getByRole("button", { name: "Enter the garden" }).tap();
  await expect(liveStatus).toHaveText(
    /^(?=.*Bell flower)(?=.*Reed)(?=.*Mushroom)(?=.*Grass tuft).*played on loop step \d+\.$/,
    { timeout: 30_000 },
  );

  await canvas.tap({ position: { x: 195, y: 430 } });
  await expect(page.getByRole("status")).toHaveText(
    "Your little garden is full. Remove a plant or undo to make room.",
  );
  await page.getByRole("button", { name: "Remove a plant" }).tap();
  await canvas.tap({ position: { x: 195, y: 430 } });
  await expect(page.getByText("11/12")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(page.getByText("12/12")).toBeVisible();

  await page.getByRole("button", { name: "Clear garden" }).tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Clear it" }).tap();
  await expect(page.getByText("0/12")).toBeVisible();
  await page.keyboard.press("Control+z");
  await expect(page.getByText("12/12")).toBeVisible();

  await page.getByRole("button", { name: "Show sound controls" }).tap();
  const tempoSlider = page.getByRole("slider", { name: "Garden tempo" });
  await tempoSlider.focus();
  await tempoSlider.press("End");
  await expect(page.getByText("120 BPM", { exact: true })).toBeVisible();
  const volumeSlider = page.getByRole("slider", { name: "Garden volume" });
  await volumeSlider.focus();
  await volumeSlider.press("End");
  await expect(page.getByText("100%", { exact: true })).toBeVisible();
  const stepBeforeMute = await page.getByTestId("loop-step").textContent();
  await page.getByRole("button", { name: "Hide sound controls" }).focus();
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Unmute garden (M)" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(
    () => page.getByTestId("loop-step").textContent(),
    { timeout: 5_000 },
  ).not.toBe(stepBeforeMute);
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Mute garden (M)" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(pageErrors).toEqual([]);
});

test("shared gardens load on demand and edits save a separate copy", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");

  const canvas = page.locator('[data-testid="garden-canvas"] canvas');
  await expect(canvas).toBeVisible();
  await page.getByRole("button", { name: "Select Reed seed" }).tap();
  await canvas.tap({ position: { x: 195, y: 430 } });
  await expect(page.getByText("1/12")).toBeVisible();

  await page.getByRole("button", { name: "Show sound controls" }).tap();
  const tempoSlider = page.getByRole("slider", { name: "Garden tempo" });
  await tempoSlider.focus();
  await tempoSlider.press("End");
  await expect(page.getByText("120 BPM", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide sound controls" }).tap();

  await page.getByRole("button", { name: "Save and copy garden link" }).tap();
  const firstUrl = await page.getByLabel("Share link").inputValue();
  const firstId = new URL(firstUrl).searchParams.get("garden");
  expect(firstId).toBeTruthy();
  await expect(
    page.locator('[role="status"]').filter({ hasText: "Garden link copied" }),
  ).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(firstUrl);

  await page.goto(firstUrl);
  await expect(page.getByRole("button", { name: "Tap to hear the shared garden" }))
    .toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("1/12")).toBeVisible();
  await expect(
    page.locator('[role="status"]').filter({ hasText: "Shared garden loaded" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Tap to hear the shared garden" })).toBeVisible();
  await expect(page.getByTestId("loop-step")).toHaveText("Loop waiting");
  await page.getByRole("button", { name: "Show sound controls" }).tap();
  await expect(page.getByText("120 BPM", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide sound controls" }).tap();

  await page.getByRole("button", { name: "Select Mushroom seed" }).tap();
  await canvas.tap({ position: { x: 195, y: 350 } });
  await expect(page.getByText("2/12")).toBeVisible();
  await page.getByRole("button", { name: "Save and copy garden link" }).tap();

  const secondUrl = await page.getByLabel("Share link").inputValue();
  const secondId = new URL(secondUrl).searchParams.get("garden");
  expect(secondId).toBeTruthy();
  expect(secondId).not.toBe(firstId);
  await expect(
    page.locator('[role="status"]').filter({ hasText: "original shared garden is unchanged" }),
  ).toBeVisible();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(secondUrl);

  const originalResponse = await page.request.get(
    new URL(`/gardens/${firstId}`, firstUrl).toString(),
  );
  const copyResponse = await page.request.get(
    new URL(`/gardens/${secondId}`, secondUrl).toString(),
  );
  expect(originalResponse.status()).toBe(200);
  expect(copyResponse.status()).toBe(200);
  expect((await originalResponse.json()).plants).toHaveLength(1);
  expect((await copyResponse.json()).plants).toHaveLength(2);
});

test("shared garden not-found and load errors are announced", async ({ page }) => {
  await page.goto("/?garden=missing-garden");
  await expect(
    page.locator('[role="alert"]').filter({ hasText: "That shared garden couldn’t be found" }),
  ).toBeVisible();

  await page.route("**/gardens/network-failure", (route) => route.abort());
  await page.goto("/?garden=network-failure");
  await expect(
    page.locator('[role="alert"]').filter({ hasText: "We couldn’t load this garden" }),
  ).toBeVisible();

  await page.route("**/gardens", (route) => route.fulfill({
    status: 429,
    contentType: "application/json",
    body: JSON.stringify({ error: "Rate limited" }),
  }));
  await page.getByRole("button", { name: "Save and copy garden link" }).tap();
  await expect(
    page.locator('[role="alert"]').filter({ hasText: "Too many gardens have been saved recently" }),
  ).toBeVisible();
});

test("ground drags guide the fireflies while taps still plant", async ({ page }) => {
  await page.goto("/");
  const canvasContainer = page.locator('[data-testid="garden-canvas"]');
  const canvas = canvasContainer.locator("canvas");
  await expect(canvasContainer).toHaveAttribute("data-garden-interactions-ready", "true");
  await expect(page.getByRole("button", { name: "Use classic loop" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Keep the gesture on the visible island, clear of the mobile controls panel.
  await page.mouse.move(195, 350);
  await page.mouse.down();
  await page.mouse.move(225, 365, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByText("0/12")).toBeVisible();
  await expect(
    page.locator('[role="status"]').filter({ hasText: "fireflies are following your hand" }),
  ).toBeVisible();

  await canvas.tap({ position: { x: 195, y: 350 } });
  await expect(page.getByText("1/12")).toBeVisible();
  await page.getByRole("button", { name: "Use classic loop" }).tap();
  await expect(page.getByRole("button", { name: "Use firefly swarm" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Use firefly swarm" }).tap();
  await expect(page.getByRole("button", { name: "Use classic loop" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});
