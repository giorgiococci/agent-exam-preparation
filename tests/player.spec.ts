import { expect, test } from "@playwright/test";

test("studies a cited lesson, practises it, and reloads progress", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("2 / 58", { exact: true })).toBeVisible();
  await expect(page.getByText("Limited exam coverage")).toBeVisible();
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await page.getByRole("searchbox").fill("does not exist");
  await expect(page.getByText("No lessons match this search.")).toBeVisible();
  await page.getByRole("searchbox").fill("canary");
  await expect(page.getByRole("heading", { name: /without losing your rollback path/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Safe rollout: define the endpoint and deployment" }))
    .toHaveAttribute("href", /learn\.microsoft\.com\/.*#define-the-endpoint-and-deployment$/);
  await page.getByRole("button", { name: "Mark lesson complete" }).click();
  await page.getByRole("button", { name: "Practice this slice" }).click();
  await page.getByRole("radio", { name: /Mirror a portion of ordinary requests/ }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByRole("heading", { name: "Correct", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Test with mirrored traffic without changing the client response" }))
    .toHaveAttribute("href", /#test-the-deployment-with-mirrored-traffic$/);
  await page.reload();
  await expect(page.getByText("1 / 2", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Results" }).click();
  await expect(page.getByText(/1 \/ 1 correct/)).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export progress" }).click();
  const backup = await downloaded;
  expect(backup.suggestedFilename()).toBe("ai-300-progress.json");
  await page.getByLabel("Import progress", { exact: false }).setInputFiles(await backup.path());
  await expect(page.getByRole("status")).toHaveText("Progress imported.");
});

test("completes the troubleshooting exercise and opens objective practice with no Azure access", async ({ page }) => {
  await page.route(/https:\/\//, (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await page.getByRole("searchbox").fill("simulated timeout");
  const lesson = page.getByRole("article").filter({ hasText: "Test and troubleshoot a managed online endpoint" });
  const exercise = lesson.getByRole("region", { name: "Guided exercise" });
  await expect(exercise.getByText("No Azure subscription, account, or resources required.")).toBeVisible();
  const request = lesson.locator('pre[aria-label="Simulated request body: POST /score"] code');
  await expect(request).toBeVisible();
  expect(await request.textContent()).toBe('{\n  "temperature_c": 72,\n  "vibration_mm_s": 12\n}');
  const traffic = exercise.locator('pre[aria-label="Simulated traffic log (selected fields)"] code');
  await expect(traffic).toBeVisible();
  expect(await traffic.textContent()).toBe('{\n  "DeploymentName": "green",\n  "ResponseCode": 408,\n  "TotalDurationMs": 5012\n}');
  await page.getByRole("searchbox").fill("exceeded its 4.5-second budget");
  await expect(exercise.getByText(/feature lookup exceeded its 4.5-second budget/)).toBeVisible();
  const solution = exercise.getByText(/Focus on the feature lookup on green/);
  await expect(solution).toBeHidden();
  await exercise.getByText("Show worked solution").click();
  await expect(solution).toBeVisible();
  await lesson.getByRole("button", { name: "Practice this slice" }).click();
  await expect(page.getByLabel("Objective").locator("option:checked")).toHaveText("Test and troubleshoot model endpoints");
  await expect(page.getByText(/Question 1 of 5/)).toBeVisible();
  const response = page.locator('pre[aria-label="Simulated response body: HTTP 200"] code');
  await expect(response).toBeVisible();
  expect(await response.textContent()).toBe('{\n  "priority": "low"\n}');
  await page.getByRole("radio", { name: /Record a prediction assertion failure/ }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByRole("heading", { name: "Correct", exact: true })).toBeVisible();
});

test("deep-links the mirroring limits and displays the figure without a click", async ({ page }) => {
  const path = "https://learn.microsoft.com/en-us/azure/machine-learning";
  const figureUrl = `${path}/media/how-to-safely-rollout-managed-endpoints/endpoint-concept-mirror.png?view=azureml-api-2`;
  const sectionUrl = `${path}/how-to-safely-rollout-online-endpoints?view=azureml-api-2#test-the-deployment-with-mirrored-traffic`;
  const requests: string[] = [];
  let offline = false;
  await page.route("https://learn.microsoft.com/**", async (route) => {
    requests.push(route.request().url());
    if (offline) await route.abort();
    else await route.fulfill({
      contentType: "image/png",
      body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aX2YAAAAASUVORK5CYII=", "base64"),
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await expect(page.getByText(/at most 50% of traffic/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Mirroring limits:", exact: false })).toHaveAttribute("href", sectionUrl);
  const figure = page.getByRole("figure").filter({ has: page.getByRole("link", { name: "Diagram source: Microsoft Learn" }) });
  await expect(figure.getByRole("link", { name: "Diagram source: Microsoft Learn" })).toHaveAttribute("href", sectionUrl);
  await figure.scrollIntoViewIfNeeded();
  await expect(figure.getByRole("img", { name: /only blue responds to clients/ })).toHaveJSProperty("naturalWidth", 1);
  expect(requests).toEqual([figureUrl]);

  offline = true;
  await page.reload();
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await figure.scrollIntoViewIfNeeded();
  await expect(figure.getByRole("status")).toHaveText(/Diagram unavailable/);
  await expect(figure.getByText(/green receives copies of 10%/)).toBeVisible();
  expect(requests).toEqual([figureUrl, figureUrl]);
});

test("resumes a flagged timed attempt and reveals explanations only after expiry", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: "Mock exam" }).click();
  await page.getByLabel("Question count").fill("2");
  await page.getByLabel("Duration (minutes)").fill("1");
  await page.getByRole("button", { name: "Start exam" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.getByRole("radio").first().check();
  await page.getByRole("button", { name: "Flag for review" }).click();
  await expect(page.getByText("Correct answer:", { exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole("button", { name: "Mock exam" }).click();
  await expect(page.getByRole("button", { name: "Question 1, answered, flagged" })).toBeVisible();
  await expect(page.getByRole("radio").first()).toBeChecked();
  await page.getByRole("button", { name: "Question 2", exact: true }).click();
  await expect(page.getByRole("radio").first()).not.toBeChecked();
  await page.clock.fastForward(61_000);
  await expect(page.getByRole("heading", { name: "Results", exact: true })).toBeVisible();
  await expect(page.getByText("Time expired", { exact: false })).toBeVisible();
  await expect(page.getByText("Correct answer:", { exact: true })).toHaveCount(2);
});

test("keeps study controls usable at a narrow dark-mode viewport", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await page.getByRole("searchbox").fill("simulated timeout");
  const exercise = page.getByRole("region", { name: "Guided exercise" });
  const log = exercise.locator('pre[aria-label^="Simulated application log"]');
  await expect(log).toBeVisible();
  expect(await log.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "Practice", exact: true }).click();
  await expect(page.getByLabel("Difficulty")).toBeVisible();
  await page.getByLabel("Difficulty").selectOption("advanced");
  await expect(page.getByText(/Question 1 of 3/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
