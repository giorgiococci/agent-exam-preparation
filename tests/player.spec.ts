import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { Course } from "../src/contracts.ts";

const rollout = "Roll out an online model without losing your rollback path";
const troubleshooting = "Test and troubleshoot a managed online endpoint";
const inference = "Choose and deploy online or batch inference";

async function useCourseVariant(page: Page, update: (data: Course) => void) {
  await page.route(/\/@id\/__x00__virtual:exam-course(?:\?|$)/, async (route) => {
    const response = await route.fetch();
    const [body] = (await response.text()).split("\n", 1);
    const start = "export default ";
    expect(body.startsWith(start)).toBe(true);
    const data: Course = JSON.parse(body.slice(start.length));
    update(data);
    await route.fulfill({ response, body: start + JSON.stringify(data) });
  });
}

test("renders searchable lesson emphasis, lists and tables without mobile page overflow", async ({ page }) => {
  await useCourseVariant(page, (data) => {
    const lesson = data.modules.find(({ id }) => id === "safe-online-rollout");
    if (!lesson) throw new Error("The browser test package is missing the rollout lesson.");
    lesson.sections[0].blocks = [
      { type: "paragraph", text: "**Important:** this is an *illustration* of `whatIf`." },
      { type: "list", items: ["Inspect the plan", "Check the target"] },
      { type: "table", caption: "Deployment evidence", columns: ["Stage", "Observation"],
        rows: [["Preview", "No resources have changed"], ["Verified apply", "Silver heron checkpoint"]] },
    ];
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/#study");
  await page.getByRole("searchbox").fill("silver heron checkpoint");
  await page.getByRole("main").getByRole("link", { name: rollout, exact: true }).click();
  const lesson = page.getByRole("article");
  await expect(lesson.locator("strong").filter({ hasText: /^Important:$/ })).toBeVisible();
  await expect(lesson.locator("em").filter({ hasText: /^illustration$/ })).toBeVisible();
  await expect(lesson.locator("code").filter({ hasText: /^whatIf$/ })).toBeVisible();
  await expect(lesson.getByRole("listitem").filter({ hasText: "Inspect the plan" })).toBeVisible();
  const table = lesson.getByRole("table", { name: "Deployment evidence" });
  await expect(table.getByRole("cell", { name: "Silver heron checkpoint" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.setViewportSize({ width: 1440, height: 900 });
  const paragraph = lesson.locator("details p", { hasText: "this is an illustration of" });
  const width = (locator: typeof paragraph) => locator.evaluate((element) => element.getBoundingClientRect().width);
  expect(await width(paragraph)).toBeCloseTo(await width(table), 0);
});

test("shows shared case material and reveals all feedback only after submission", async ({ page }) => {
  let standaloneCount = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await useCourseVariant(page, (data) => {
    const lesson = data.modules.find(({ id }) => id === "safe-online-rollout");
    if (!lesson) throw new Error("Missing rollout lesson.");
    const questions = data.questions.filter(({ objectiveId }) => objectiveId === lesson.objectiveId).slice(0, 3);
    for (const [index, question] of questions.entries()) {
      question.correctOptionId = question.options[index === 1 ? 1 : 0].id;
    }
    lesson.caseStudy = {
      title: "Compare deployments", scenario: "Read the shared run record.",
      examples: [{ label: "Shared run record", format: "json", content: {
        case: "spring heron",
        note: "A long diagnostic note must stay readable without having to scroll horizontally across the case.",
      } }],
      sourceIds: lesson.sections[0].sourceIds,
      questionIds: questions.map(({ id }) => id),
    };
    const caseIds = new Set(data.modules.flatMap(({ caseStudy }) => caseStudy?.questionIds ?? []));
    standaloneCount = data.questions.length - caseIds.size;
  });
  await page.goto("/#study");
  await page.context().setOffline(true);
  await page.getByRole("searchbox").fill("spring heron");
  await page.getByRole("main").getByRole("link", { name: rollout, exact: true }).click();
  const study = page.getByRole("region", { name: "Case study" });
  await expect(study.getByText("Shared run record", { exact: true })).toBeVisible();
  expect(await study.locator("pre").evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  const submit = study.getByRole("button", { name: "Submit case study" });
  const groups = study.getByRole("group");
  await expect(groups).toHaveCount(3);
  await groups.nth(0).getByRole("radio").first().check();
  await groups.nth(1).getByRole("radio").first().check();
  await expect(submit).toBeDisabled();
  await groups.nth(2).getByRole("radio").first().check();
  await expect(study.getByRole("region", { name: /Question \d+ feedback/ })).toHaveCount(0);
  await submit.click();
  await expect(study.getByRole("region", { name: /Question \d+ feedback/ })).toHaveCount(3);
  await expect(study.getByRole("heading", { name: "2 / 3 correct" })).toBeVisible();
  await expect(study.getByRole("region", { name: "Question 2 feedback" }).getByRole("heading", { name: "Incorrect" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await study.getByRole("button", { name: "Try case again" }).click();
  await expect(submit).toBeDisabled();
  await expect(study.getByRole("region", { name: /Question \d+ feedback/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Mock exam", exact: true }).click();
  await expect(page.getByRole("spinbutton", { name: "Question count" })).toHaveAttribute("max", String(standaloneCount));
});

test("reveals cited flashcard answers and resumes spaced review offline", async ({ page }) => {
  await useCourseVariant(page, (data) => {
    for (const lesson of data.modules) delete lesson.flashcards;
    const lesson = data.modules.find(({ id }) => id === "safe-online-rollout");
    if (!lesson) throw new Error("Missing rollout lesson.");
    lesson.flashcards = ["alpha", "beta"].map((id) => ({
      id: `card-${id}`, prompt: `Recall ${id}`, answer: `Answer for ${id}`,
      sourceIds: lesson.sections[0].sourceIds, sectionLinks: lesson.sections[0].sectionLinks,
    }));
  });
  await page.clock.install({ time: new Date("2026-11-30T09:00:00Z") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#study/safe-online-rollout");
  await page.context().setOffline(true);
  await page.getByRole("link", { name: "Review with flashcards" }).click();
  await expect(page.getByRole("heading", { name: "Recall alpha" })).toBeVisible();
  await expect(page.getByText("Answer for alpha")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "I remembered" })).toHaveCount(0);
  await page.getByRole("button", { name: "Show answer" }).click();
  await expect(page.getByText("Answer for alpha")).toBeFocused();
  await expect(page.locator("main .citations a").first()).toBeVisible();
  await page.getByRole("button", { name: "Review again" }).click();
  await expect(page.getByRole("heading", { name: "Recall beta" })).toBeFocused();
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.getByRole("button", { name: "I remembered" }).click();
  await expect(page.getByRole("heading", { name: "You're caught up" })).toBeVisible();
  await page.context().setOffline(false);
  await page.reload();
  await expect(page.getByRole("heading", { name: "You're caught up" })).toBeVisible();
  await page.context().setOffline(true);
  await page.clock.fastForward(10 * 60_000);
  await expect(page.getByRole("heading", { name: "Recall alpha" })).toBeVisible();
  await expect(page.getByText("1 ready to review")).toBeVisible();
  await expect(page.getByText("Answer for alpha")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("studies a cited lesson, practises it, and reloads progress", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("3 / 58", { exact: true })).toBeVisible();
  await expect(page.getByText("Limited exam coverage")).toBeVisible();
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await page.getByRole("searchbox").fill("zz-no-such-topic-zz");
  await expect(page.getByRole("status")).toHaveText("No objectives or lessons match your search and filters.");
  await page.getByRole("searchbox").fill("canary");
  await page.getByRole("main").getByRole("link", { name: rollout, exact: true }).click();
  await expect(page.getByRole("heading", { name: rollout })).toBeVisible();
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
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByText("1 / 3", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Results" }).click();
  await expect(page.getByText(/1 \/ 1 correct/)).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export progress" }).click();
  const backup = await downloaded;
  expect(backup.suggestedFilename()).toBe("ai-300-progress.json");
  await page.getByLabel("Import progress", { exact: false }).setInputFiles(await backup.path());
  await expect(page.getByRole("status")).toHaveText("Progress imported.");
});

test("finds objectives and lesson content while keeping coverage and filters visible", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await page.getByRole("link", { name: "View coverage map" }).click();
  await expect(page.getByText("3 / 58 objectives covered", { exact: true })).toBeVisible();
  await expect(page.getByText(/55 not covered/)).toBeVisible();
  const search = page.getByRole("searchbox");
  const coverage = page.getByRole("combobox", { name: "Coverage", exact: true });
  const { width, height } = await search.evaluate((input) => {
    const { width, height } = input.getBoundingClientRect();
    return { width, height };
  });
  expect(width).toBeGreaterThanOrEqual(600);
  expect(height).toBeGreaterThanOrEqual(52);
  await coverage.selectOption("covered");
  await expect(page.getByRole("status")).toHaveText("3 of 58 objectives match");
  await expect(page.getByRole("main").getByRole("link", { name: rollout, exact: true })).toBeVisible();
  await search.fill("4.5-SECOND  budget");
  await expect(page.getByRole("status")).toHaveText("1 of 58 objectives match");
  await expect(page.getByText("Found in: Investigate a simulated timeout")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: troubleshooting, exact: true }).click();
  await page.getByRole("link", { name: "Back to study guide" }).click();
  await expect(search).toHaveValue("4.5-SECOND  budget");
  await expect(coverage).toHaveValue("covered");
  await search.fill("datastores");
  await expect(page.getByRole("status")).toHaveText("No objectives or lessons match your search and filters.");
  await coverage.selectOption("gap");
  await expect(page.getByRole("status")).toHaveText("1 of 58 objectives match");
  const gap = page.getByRole("listitem").filter({ has: page.getByRole("heading", { name: "Create and manage datastores" }) });
  await expect(gap.getByText("Not covered", { exact: true })).toBeVisible();
  await expect(gap.getByRole("link")).toHaveCount(0);
  await search.clear();
  await expect(page.getByRole("status")).toHaveText("55 of 58 objectives match");
  await expect(page.getByRole("main").getByRole("link", { name: rollout, exact: true })).toHaveCount(0);
});

test("opens one lesson at a time and resumes the next incomplete lesson in blueprint order", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue studying" }).click();
  const firstHeading = page.getByRole("heading", { name: inference, level: 1 });
  const secondHeading = page.getByRole("heading", { name: troubleshooting, level: 1 });
  await expect(firstHeading).toBeFocused();
  await expect(page.getByRole("article")).toHaveCount(1);
  const pager = page.getByRole("navigation", { name: "Adjacent lessons" });
  await expect(pager.getByRole("link", { name: /Previous lesson/ })).toHaveCount(0);
  await pager.getByRole("link", { name: /Next lesson.*troubleshoot/ }).click();
  await expect(secondHeading).toBeVisible();
  await expect(firstHeading).toHaveCount(0);
  await expect(page).toHaveURL(/#study\/test-and-troubleshoot-model-endpoints$/);
  await page.reload();
  await expect(secondHeading).toBeVisible();
  await page.goBack();
  await expect(firstHeading).toBeVisible();
  await page.goForward();
  await expect(secondHeading).toBeVisible();
  await pager.getByRole("link", { name: /Previous lesson.*batch inference/ }).click();
  await expect(firstHeading).toBeVisible();
  await page.getByRole("button", { name: "Mark lesson complete" }).click();
  await page.getByRole("link", { name: "Back to study guide" }).click();
  const completed = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: inference, exact: true }) });
  await expect(completed.getByText("Completed", { exact: true })).toBeVisible();
  await expect(completed.getByText("Covered", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Continue studying" }).click();
  await expect(secondHeading).toBeVisible();
  await page.goto("/#study/unavailable-lesson");
  await expect(page.getByRole("alert")).toHaveText(/That lesson is not available/);
  await expect(page.getByRole("main").getByRole("link", { name: rollout, exact: true })).toBeVisible();
});

test("keeps published lesson links available in the study side menu while reading", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await page.goto("/#study");
  const rail = page.getByRole("navigation", { name: "Published lessons" });
  await expect(rail.getByRole("link")).toHaveText([inference, troubleshooting, rollout]);
  await page.getByRole("searchbox").fill("datastores");
  await rail.getByRole("link", { name: troubleshooting, exact: true }).click();
  await expect(page.getByRole("heading", { name: troubleshooting, level: 1 })).toBeFocused();
  await expect(rail.getByRole("link", { name: troubleshooting })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Mark lesson complete" }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(640);
  const rolloutLink = rail.getByRole("link", { name: rollout });
  await expect(rolloutLink).toBeInViewport();
  await rolloutLink.click();
  await expect(page.getByRole("heading", { name: rollout, level: 1 })).toBeFocused();
  await expect(rail.locator('[aria-current="page"]')).toHaveText(rollout);
  await page.getByRole("link", { name: "Back to study guide" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("datastores");
  await page.getByRole("button", { name: "Practice", exact: true }).click();
  await expect(rail).toHaveCount(0);
});

test("finds the online and batch lesson and studies its exercise offline", async ({ page }) => {
  await page.route(/https:\/\//, (route) => route.abort());
  await page.goto("/#study");
  await page.getByRole("searchbox").fill("mini_batch_size");
  await expect(page.getByText("Found in: Assemble a batch model deployment and follow the job")).toBeVisible();
  await page.getByRole("main").getByRole("link", { name: inference, exact: true }).click();
  const diagram = page.getByRole("figure").filter({ has: page.getByRole("link", { name: "Diagram source: Microsoft Learn" }) });
  await diagram.scrollIntoViewIfNeeded();
  await expect(diagram.getByRole("status")).toHaveText(/Diagram unavailable/);
  await expect(diagram.getByRole("link")).toHaveAttribute("href", /concept-endpoints-batch.*#batch-deployments$/);
  const exercise = page.getByRole("region", { name: "Guided exercise" });
  await expect(exercise.getByText(/Job still running; no predictions file confirmed/)).toBeVisible();
  await expect(exercise.getByText(/The report is not ready at 01:10/)).toBeHidden();
  await exercise.getByText("Show worked solution").click();
  await expect(exercise.getByText(/The report is not ready at 01:10/)).toBeVisible();
  await page.getByRole("button", { name: "Practice this slice" }).click();
  await expect(page.getByLabel("Objective").locator("option:checked")).toHaveText(
    "Deploy models as real-time or batch endpoints with managed inference options");
  await expect(page.getByText(/Question 1 of 5/)).toBeVisible();
  await page.getByRole("radio", { name: /Serve the model through a managed online endpoint/ }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await expect(page.getByRole("heading", { name: "Correct", exact: true })).toBeVisible();
});

test("completes the troubleshooting exercise and opens objective practice with no Azure access", async ({ page }) => {
  await page.route(/https:\/\//, (route) => route.abort());
  await page.goto("/");
  await page.getByRole("button", { name: "Study guide", exact: true }).click();
  await page.getByRole("searchbox").fill("exceeded its 4.5-second budget");
  await page.getByRole("main").getByRole("link", { name: troubleshooting, exact: true }).click();
  const lesson = page.getByRole("article");
  const exercise = lesson.getByRole("region", { name: "Guided exercise" });
  await expect(exercise.getByText("No Azure subscription, account, or resources required.")).toBeVisible();
  const request = lesson.locator('pre[aria-label="Simulated request body: POST /score"] code');
  await expect(request).toBeVisible();
  expect(await request.textContent()).toBe('{\n  "temperature_c": 72,\n  "vibration_mm_s": 12\n}');
  const traffic = exercise.locator('pre[aria-label="Simulated traffic log (selected fields)"] code');
  await expect(traffic).toBeVisible();
  expect(await traffic.textContent()).toBe('{\n  "DeploymentName": "green",\n  "ResponseCode": 408,\n  "TotalDurationMs": 5012\n}');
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
  await page.getByRole("main").getByRole("link", { name: rollout, exact: true }).click();
  await expect(page.getByText(/at most 50% of traffic/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Mirroring limits:", exact: false })).toHaveAttribute("href", sectionUrl);
  const figure = page.getByRole("figure").filter({ has: page.getByRole("link", { name: "Diagram source: Microsoft Learn" }) });
  await expect(figure.getByRole("link", { name: "Diagram source: Microsoft Learn" })).toHaveAttribute("href", sectionUrl);
  await figure.scrollIntoViewIfNeeded();
  await expect(figure.getByRole("img", { name: /only blue responds to clients/ })).toHaveJSProperty("naturalWidth", 1);
  expect(requests).toEqual([figureUrl]);

  offline = true;
  await page.reload();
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
  const search = page.getByRole("searchbox");
  expect(await search.evaluate((input) => input.getBoundingClientRect().width)).toBeGreaterThanOrEqual(280);
  await search.fill("simulated timeout");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const rail = page.getByRole("navigation", { name: "Published lessons" });
  const toggle = rail.getByRole("button", { name: "Published lessons" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await rail.getByRole("link", { name: troubleshooting, exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const exercise = page.getByRole("region", { name: "Guided exercise" });
  const log = exercise.locator('pre[aria-label^="Simulated application log"]');
  await expect(log).toBeVisible();
  expect(await log.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole("button", { name: "Practice", exact: true }).click();
  await expect(page.getByLabel("Difficulty")).toBeVisible();
  await page.getByLabel("Difficulty").selectOption("advanced");
  await expect(page.getByText(/Question 1 of 4/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});
