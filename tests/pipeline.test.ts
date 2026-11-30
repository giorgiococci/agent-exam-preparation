import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { draftSchema } from "../src/contracts.ts";
import type { Draft, Review, Source } from "../src/contracts.ts";
import { extractBlueprint, hash } from "../src/pipeline/blueprint.ts";
import type { SourceProvider } from "../src/pipeline/learn.ts";
import { assembleCourse, inputDigest, prepare, publish, reviewInput } from "../src/pipeline/workspace.ts";

const guideUrl = "https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/ts-123";
const credentialUrl = "https://learn.microsoft.com/en-us/credentials/certifications/testing/";
const technicalUrl = "https://learn.microsoft.com/en-us/testing/technical";
const retrievedAt = "2026-11-30T08:00:00.000Z";
const guideText = `# Study guide for Exam TS-123: Local Test
[How to earn the certification](${credentialUrl})
## Skills measured as of November 1, 2026
### Skills at a glance
- Maintain tests (20–30%)
- Analyze outcomes
### Maintain tests (20–30%)
#### Design test runs
- Design a recoverable test run
### Analyze outcomes
#### Review metrics
- Review latency
## Study resources
- Not part of the blueprint`;
const credentialText = '<a href="/schedule?examUid=exam.TS-123&amp;examUrl=example">Schedule</a>';
const source = (id: string, url: string, content: string): Source => ({
  id, url, title: id, retrievedAt, publisher: "Microsoft Learn", digest: hash(content),
  retrievedVia: id === "credential" ? "learn-credential-page" : "learn-mcp",
});
const guide = source("guide", guideUrl, guideText);
const credential = source("credential", credentialUrl, credentialText);
const tech = source("technical", technicalUrl, "Technical evidence for the fixture.");
const blueprint = extractBlueprint("TS-123", guide, guideText, credential, credentialText);
const state = { request: { code: "TS-123", urls: [technicalUrl] }, blueprint, documents: [guide, credential, tech] };
const objectiveId = blueprint.domains[0].objectives[0].id;
const question = (id: string, prompt: string): Draft["questions"][number] => ({
  id, objectiveId, prompt, type: "single-choice", origin: "ai-generated", difficulty: "foundation",
  options: [
    { id: "inspect", text: "Inspect recent output.", explanation: "The output shows the observed result." },
    { id: "drop", text: "Discard the output.", explanation: "Discarding it loses the result." },
    { id: "skip", text: "Skip the run.", explanation: "Skipping produces no output." },
  ],
  correctOptionId: "inspect", explanation: "Preserve the evidence.", sourceIds: [tech.id],
});
const draft: Draft = {
  schemaVersion: 1, examId: blueprint.examId, author: "Test author", questions: [
    question("one", "What evidence should a team keep?"), question("two", "What should a tester inspect?"),
  ],
  modules: [{
    id: "lesson", objectiveId, title: "Test evidence", summary: "Review evidence.",
    sections: [
      { title: "Capture", paragraphs: ["Keep recent output."], sourceIds: [tech.id] },
      { title: "Inspect", paragraphs: ["Check the recorded result."], sourceIds: [tech.id] },
    ],
  }],
};
const review: Review = {
  schemaVersion: 1, reviewer: "Test reviewer", reviewedAt: retrievedAt, inputDigest: inputDigest(state, draft),
  decisions: [
    { kind: "module", id: "lesson", verdict: "approved", rationale: "Citations support the lesson." },
    ...draft.questions.map(({ id }) => ({ kind: "question" as const, id, verdict: "approved" as const, rationale: "One answer." })),
  ],
};

test("extracts dated official headings and ranges without interpreting missing weights", () => {
  assert.equal(blueprint.status, "schedulable");
  assert.equal(blueprint.effective, "November 1, 2026");
  assert.deepEqual(blueprint.domains.map((domain) => domain.weight), [{ min: 20, max: 30 }, null]);
  assert.deepEqual(blueprint.domains.flatMap((domain) => domain.objectives.map(({ title }) => title)),
    ["Design a recoverable test run", "Review latency"]);
  assert.equal(extractBlueprint("TS-123", guide, guideText, credential, "This exam has been retired").status, "retired");
  assert.throws(() => extractBlueprint("TS-123", guide, `${guideText}\n## Skills measured as of a future date`, credential, ""), /one official skills outline/);
  assert.throws(() => extractBlueprint("TS-123", guide, guideText.replace("### Maintain tests", "### Wrong domain"), credential, credentialText), /does not match/);
});

test("publishes only with matching independent approvals and marks uncovered objectives", () => {
  const course = assembleCourse(state, draft, review);
  assert.deepEqual(course.coverage.map(({ status }) => status), ["covered", "gap"]);
  assert.throws(() => assembleCourse(state, { ...draft, author: "Changed after approval" }, review), /does not match/);
  assert.throws(() => assembleCourse(state, draft, { ...review, reviewer: draft.author }), /must be different/);
  assert.throws(() => assembleCourse(state, draft, { ...review, decisions: review.decisions.slice(0, -1) }), /lacks an independent approval/);
  const invalid = { ...draft, questions: [draft.questions[0], {
    ...draft.questions[1], prompt: draft.questions[0].prompt.toUpperCase(), correctOptionId: "missing", sourceIds: ["unknown"],
  }] };
  assert.throws(() => assembleCourse(state, invalid, { ...review, inputDigest: inputDigest(state, invalid) }),
    /unknown citation[\s\S]+Duplicate question prompt[\s\S]+Invalid answer options/);
});

test("binds section links and remote figures to a cited source", () => {
  const module = draft.modules[0];
  const [section, ...rest] = module.sections;
  const withReferences = (sourceId: string, path: string): Draft => ({
    ...draft, modules: [{ ...module, sections: [{
      ...section, sectionLinks: [{ sourceId, anchor: "monitor-the-run", label: "Monitor the run" }],
      figure: { sourceId, path, alt: "Test flow.", caption: "Monitor the run." },
    }, ...rest] }],
  });
  const valid = withReferences(tech.id, "media/testing/test-flow.png");
  assert.equal(assembleCourse(state, valid, { ...review, inputDigest: inputDigest(state, valid) })
    .modules[0].sections[0].sectionLinks?.[0].anchor, "monitor-the-run");
  const unbound = withReferences(guide.id, "media/testing/test-flow.png");
  assert.throws(() => assembleCourse(state, unbound, { ...review, inputDigest: inputDigest(state, unbound) }),
    /section link outside its citations[\s\S]+figure without a cited technical source/);
  assert.equal(draftSchema.safeParse(withReferences(tech.id, "media/../test-flow.png")).success, false);
});

test("publishes guided exercises only with links to their cited sources", () => {
  const module = draft.modules[0];
  const withExercise = (sourceId: string): Draft => ({
    ...draft, modules: [{ ...module, exercise: {
      title: "Investigate the run", scenario: "The test returned a simulated result.",
      tasks: ["Compare the result with the fixture."], solution: ["The status differs."],
      examples: [{ label: "Test response", format: "json", content: { status: "skipped" } }],
      sourceIds: [tech.id], sectionLinks: [{ sourceId, anchor: "monitor-the-run", label: "Monitor the run" }],
    } }],
  });
  const assemble = (candidate: Draft) =>
    assembleCourse(state, candidate, { ...review, inputDigest: inputDigest(state, candidate) });
  const valid = withExercise(tech.id);
  assert.deepEqual(assemble(valid).modules[0].exercise, valid.modules[0].exercise);
  assert.throws(() => assemble(withExercise(guide.id)), /section link outside its citations/);
});

test("resumes a source failure, rejects tampered evidence, and preserves a published release", async () => {
  const root = await mkdtemp(join(tmpdir(), "exam-studio-test-"));
  const calls: string[] = [];
  let outage = true;
  const provider: SourceProvider = {
    async search(query) {
      assert.match(query, /Local Test/);
      calls.push("search");
      return [technicalUrl];
    },
    async fetch(url) {
      calls.push(url);
      if (url === guideUrl) return { source: guide, markdown: guideText };
      if (outage) throw new Error("technical source unavailable");
      return { source: tech, markdown: "Technical evidence for the fixture." };
    },
    async fetchCredential(url) {
      calls.push(url);
      return { source: credential, markdown: credentialText };
    },
  };
  try {
    const request = { ...state.request, urls: [] };
    await assert.rejects(prepare(root, request, false, (run) => run(provider)), /source unavailable/);
    outage = false;
    await prepare(root, request, false, (run) => run(provider));
    await prepare(root, request, false, () => { throw new Error("complete checkpoint should not use the network"); });
    assert.deepEqual(calls, [guideUrl, credentialUrl, "search", technicalUrl, technicalUrl]);
    await writeFile(join(root, "draft.json"), JSON.stringify(draft));
    await writeFile(join(root, "review.json"), JSON.stringify(review));
    assert.equal((await reviewInput(root)).inputDigest, review.inputDigest);
    const course = await publish(root);
    const release = await readFile(join(root, "releases", `${course.revision}.json`), "utf8");
    assert.equal(await readFile(join(root, "course.json"), "utf8"), release);
    await writeFile(join(root, ".exam-studio", "sources", `${tech.id}-${tech.digest}.md`), "altered");
    await assert.rejects(publish(root), /Evidence fingerprint mismatch/);
    assert.equal(await readFile(join(root, "course.json"), "utf8"), release);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
