import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { draftSchema, sourceSchema } from "../src/contracts.ts";
import type { Draft, Review, Source } from "../src/contracts.ts";
import { resolvePackage } from "../src/package-location.ts";
import { dueFlashcards, rateFlashcard, readProgress, standaloneQuestions } from "../src/frontend/study.ts";
import { extractBlueprint, hash } from "../src/pipeline/blueprint.ts";
import type { SourceProvider } from "../src/pipeline/learn.ts";
import { fetchSupplementary } from "../src/pipeline/supplementary.ts";
import { assembleCourse, confirmSources, discoverSources, evidence, inputDigest, prepare, publish, reviewInput } from "../src/pipeline/workspace.ts";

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

test("resolves only the configured package relative to the registry", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "exam-studio-package-registry-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const registry = join(root, "exam-packages.json");
  const folder = join(root, "courses", "training");
  await mkdir(folder, { recursive: true });
  await writeFile(registry, JSON.stringify({
    "TS-123": "courses\\training",
    "TS-456": "exam-packages.json",
  }));
  assert.deepEqual(await resolvePackage("ts-123", registry), { examId: "TS-123", packageFolder: folder });
  await assert.rejects(resolvePackage("TS-456", registry), /not a directory/);
  await assert.rejects(resolvePackage("AI-300", registry), /No package folder configured for AI-300/);
});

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

test("publishes flashcards only with a technical citation and their own independent approval", () => {
  const card = { id: "preserve-run-output", prompt: "What do you keep?", answer: "The run output.", sourceIds: [tech.id] };
  const withCard = (sourceId: string): Draft => ({
    ...draft, modules: [{ ...draft.modules[0], flashcards: [{ ...card, sourceIds: [sourceId] }] }],
  });
  const valid = withCard(tech.id);
  const matchingReview = { ...review, inputDigest: inputDigest(state, valid) };
  assert.throws(() => assembleCourse(state, valid, matchingReview), /flashcard:preserve-run-output lacks an independent approval/);
  const decisions: Review["decisions"] = [...review.decisions,
    { kind: "flashcard", id: card.id, verdict: "approved", rationale: "One clear recall prompt." }];
  const course = assembleCourse(state, valid, { ...matchingReview, decisions });
  assert.deepEqual(course.modules[0].flashcards, [card]);
  assert.deepEqual(standaloneQuestions(course), course.questions);
  const invalid = withCard(guide.id);
  assert.throws(() => assembleCourse(state, invalid, { ...review, inputDigest: inputDigest(state, invalid), decisions }),
    /flashcard:preserve-run-output requires a technical citation/);
});

test("schedules recalled cards farther out, resets missed cards, and reads older progress", () => {
  const now = 1_800_000_000_000;
  const day = 86_400_000;
  const first = rateFlashcard(undefined, true, now);
  assert.deepEqual(first, { level: 1, dueAt: now + day });
  const second = rateFlashcard(first, true, first.dueAt);
  assert.deepEqual(second, { level: 2, dueAt: first.dueAt + 3 * day });
  const missed = rateFlashcard(second, false, second.dueAt);
  assert.deepEqual(missed, { level: 0, dueAt: second.dueAt + 600_000 });
  assert.deepEqual(rateFlashcard(missed, true, missed.dueAt), { level: 1, dueAt: missed.dueAt + day });
  const card = { id: "test-card", prompt: "Cue", answer: "Answer", sourceIds: [tech.id] };
  const deck = [{ card }];
  const saved = { [card.id]: missed };
  assert.deepEqual(dueFlashcards(deck, undefined, now), deck);
  assert.deepEqual(dueFlashcards(deck, saved, missed.dueAt - 1), []);
  assert.deepEqual(dueFlashcards(deck, saved, missed.dueAt), deck);
  const course = assembleCourse(state, draft, review);
  const old = { schemaVersion: 1, examId: course.examId, completed: [], practice: {}, active: null, results: [] };
  assert.deepEqual(readProgress(JSON.stringify(old), course), old);
  assert.deepEqual(readProgress(JSON.stringify({ ...old, flashcards: saved }), course).flashcards, saved);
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

test("publishes structured lesson blocks and rejects a table with uneven rows", () => {
  const [module] = draft.modules;
  const [section, ...rest] = module.sections;
  const withTable = (row: string[]): Draft => ({
    ...draft, modules: [{ ...module, sections: [{
      ...section, blocks: [{ type: "table", caption: "Compare runs", columns: ["Stage", "Action"], rows: [row] }],
    }, ...rest] }],
  });
  const candidate = withTable(["Preview", "Inspect *changes*"]);
  const approved = { ...review, inputDigest: inputDigest(state, candidate) };
  assert.deepEqual(assembleCourse(state, candidate, approved).modules[0].sections[0].blocks,
    candidate.modules[0].sections[0].blocks);
  assert.throws(() => draftSchema.parse(withTable(["Preview"])), /Every table row must match the column count/);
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

test("keeps approved case questions together and rejects invalid case references", () => {
  const [module] = draft.modules;
  const withCase = (questionIds: string[], sourceIds = [tech.id]): Draft => ({
    ...draft, modules: [{ ...module, caseStudy: {
      title: "Investigate matching runs", scenario: "Compare the shared fixture.",
      examples: [{ label: "Run record", format: "json", content: { status: "skipped" } }],
      questionIds, sourceIds,
    } }],
  });
  const assemble = (candidate: Draft) =>
    assembleCourse(state, candidate, { ...review, inputDigest: inputDigest(state, candidate) });
  const ids = draft.questions.map(({ id }) => id);
  const course = assemble(withCase(ids));
  assert.deepEqual(course.modules[0].caseStudy?.questionIds, ids);
  assert.deepEqual(standaloneQuestions(course), []);
  assert.throws(() => assemble(withCase([ids[0], "unknown"])), /case study requires a question from its own objective/);
  assert.throws(() => assemble(withCase([ids[0], ids[0]])), /Case study question is used more than once/);
  assert.throws(() => assemble(withCase(ids, [guide.id])), /requires a technical citation/);
});

test("resumes a source failure, rejects tampered evidence, and preserves a published release", async () => {
  const root = await mkdtemp(join(tmpdir(), "exam-studio-test-"));
  const calls: string[] = [];
  let outage = true;
  const provider: SourceProvider = {
    async search(query) {
      assert.match(query, /Local Test/);
      calls.push("search");
      return [{ url: technicalUrl, title: tech.title, excerpt: "Technical evidence for the fixture." }];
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

const azureExample = "https://github.com/Azure/azureml-examples/blob/main/sdk/python/README.md";
const githubDocs = "https://docs.github.com/en/actions/get-started/understand-github-actions";

test("checkpoints selected official sources and requires fresh approval for their citations", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "exam-studio-official-sources-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const calls: string[] = [];
  const body = (title: string) => `# ${title}\n\n${"Fixture documentation. ".repeat(12)}`;
  const azureRaw = "https://raw.githubusercontent.com/Azure/azureml-examples/main";
  const actionsBody = "https://docs.github.com/api/article/body?pathname=%2Fen%2Factions%2Fget-started%2Funderstand-github-actions";
  const fetchDocument: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    assert.equal(init?.redirect, "error");
    const plain = { headers: { "content-type": "text/plain; charset=utf-8" } };
    if (url === `${azureRaw}/sdk/python/README.md`) return new Response(body("Azure ML sample"), plain);
    if (url === `${azureRaw}/LICENSE`) return new Response("    MIT License\n\n    Copyright (c) Microsoft Corporation.", plain);
    assert.equal(url, actionsBody);
    return new Response(body("GitHub Actions concepts"), { headers: { "content-type": "text/markdown" } });
  };
  const provider: SourceProvider = {
    async search() {
      return [{ url: githubDocs, title: "Not selected", excerpt: "" }];
    },
    async fetch(url) {
      if (url === guideUrl) return { source: guide, markdown: guideText };
      if (url === technicalUrl) return { source: tech, markdown: "Technical evidence for the fixture." };
      return fetchSupplementary(url, fetchDocument);
    },
    async fetchCredential() { return { source: credential, markdown: credentialText }; },
  };
  const run = <T>(callback: (p: SourceProvider) => Promise<T>) => callback(provider);
  await prepare(root, { ...state.request, query: "latency" }, false, run);
  assert.deepEqual(calls, [], "search must not select a supplementary source");
  await writeFile(join(root, "draft.json"), JSON.stringify(draft));
  await writeFile(join(root, "review.json"), JSON.stringify(review));
  const previous = await publish(root);
  const oldRelease = join(root, "releases", `${previous.revision}.json`);
  const published = await readFile(oldRelease, "utf8");

  const request = { ...state.request, urls: [technicalUrl, `${azureExample}#examples-available`, githubDocs] };
  const updatedState = await prepare(root, request, true, run);
  assert.deepEqual(calls, [`${azureRaw}/sdk/python/README.md`, `${azureRaw}/LICENSE`, actionsBody]);
  await prepare(root, request, false, () => { throw new Error("complete checkpoint should not use the network"); });
  const [sample, actions] = (await evidence(root)).sources.slice(-2);
  assert.deepEqual([sample, actions].map(({ url, publisher, retrievedVia }) => ({ url, publisher, retrievedVia })), [
    { url: azureExample, publisher: "Microsoft Azure", retrievedVia: "azureml-examples" },
    { url: githubDocs, publisher: "GitHub Docs", retrievedVia: "github-docs" },
  ]);
  const { file: sampleFile, ...sampleSource } = sample;
  assert.match(await readFile(join(root, sampleFile), "utf8"), /MIT License\n\n    Copyright/);
  assert.match(await readFile(join(root, actions.file), "utf8"), /CC BY 4.0/);
  assert.equal(await readFile(join(root, "course.json"), "utf8"), published);
  assert.equal(sourceSchema.safeParse({ ...sampleSource, url: actions.url }).success, false);

  const [lesson] = draft.modules;
  const updated: Draft = {
    ...draft,
    modules: [{ ...lesson, sections: lesson.sections.map((section) => ({ ...section, sourceIds: [sample.id] })) }],
    questions: draft.questions.map((item) => ({
      ...item, sourceIds: [actions.id],
      sectionLinks: [{ sourceId: actions.id, anchor: "workflows", label: "Workflows" }],
    })),
  };
  const [updatedLesson] = updated.modules;
  const [updatedSection, ...rest] = updatedLesson.sections;
  const externalFigure: Draft = {
    ...updated,
    modules: [{ ...updatedLesson, sections: [{
      ...updatedSection,
      figure: { sourceId: sample.id, path: "media/example.png", alt: "An example.", caption: "An example." },
    }, ...rest] }],
  };
  assert.throws(() => assembleCourse(updatedState, externalFigure, {
    ...review, inputDigest: inputDigest(updatedState, externalFigure),
  }), /figure without a cited technical source from Microsoft Learn/);
  await writeFile(join(root, "draft.json"), JSON.stringify(updated));
  await assert.rejects(publish(root), /Review does not match/);
  const currentReview = await reviewInput(root);
  await writeFile(join(root, "review.json"), JSON.stringify({ ...review, inputDigest: currentReview.inputDigest }));
  const next = await publish(root);
  assert.notEqual(next.revision, previous.revision);
  assert.deepEqual(next.modules[0].sections[0].sourceIds, [sample.id]);
  assert.equal(next.questions[0].sectionLinks?.[0].sourceId, actions.id);
  assert.equal(await readFile(oldRelease, "utf8"), published);
});

test("rejects unapproved providers and invalid official responses", async () => {
  const noFetch = () => { throw new Error("unexpected network"); };
  for (const url of [
    "https://github.com/Someone/azureml-examples/blob/main/README.md",
    "https://docs.github.com/en/repositories/example/page",
    `${githubDocs}?redirect=elsewhere`,
  ]) {
    await assert.rejects(prepare("unused", { code: "TS-123", urls: [url] }, false, noFetch),
      /Expected a public Microsoft Learn URL/);
  }
  await assert.rejects(fetchSupplementary(githubDocs, async () => new Response(null, { status: 404 })), /HTTP 404/);
  await assert.rejects(fetchSupplementary(githubDocs, async () => new Response("<html>sign in</html>", {
    headers: { "content-type": "text/html" },
  })), /Expected text\/markdown/);
});

test("proposes ranked sources for an uncovered objective without fetching or changing the active package", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "exam-studio-discovery-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const gap = blueprint.domains[1].objectives[0].id;
  const refinedQuery = "Diagnose latency in the official test metrics";
  const best = "https://learn.microsoft.com/en-us/testing/latency";
  const supporting = "https://learn.microsoft.com/en-us/testing/metrics";
  const unselected = "https://learn.microsoft.com/en-us/testing/timing";
  const fetches: string[] = [];
  let queries = 0;
  let outage = true;
  const provider: SourceProvider = {
    async search(query) {
      queries++;
      assert.equal(query, queries === 1 ? "Review latency. Review metrics. Analyze outcomes." : refinedQuery);
      return [
        { url: supporting, title: "Metrics", excerpt: "Includes latency." },
        { url: "https://example.com/latency", title: "Latency", excerpt: "Off-site" },
        { url: guideUrl, title: "Latency in the exam guide", excerpt: "Not technical evidence" },
        { url: `${best}?view=obsolete`, title: "Old guidance", excerpt: "Discusses latency." },
        { url: best, title: "Measure latency", excerpt: "Latency metrics" },
        { url: unselected, title: "Timing", excerpt: "Latency examples" },
      ];
    },
    async fetch(url) {
      if (url === guideUrl) return { source: guide, markdown: guideText };
      if (url === technicalUrl) return { source: tech, markdown: "Technical evidence for the fixture." };
      fetches.push(url);
      if (url === supporting && outage) throw new Error("source unavailable");
      const markdown = `Metrics evidence from ${url}.`;
      return { source: source(url === best ? "best" : "supporting", url, markdown), markdown };
    },
    async fetchCredential() { return { source: credential, markdown: credentialText }; },
  };
  const run = <T>(callback: (p: SourceProvider) => Promise<T>) => callback(provider);
  const offline = () => { throw new Error("unexpected network"); };
  await prepare(root, state.request, false, run);
  const course = assembleCourse(state, draft, review);
  const preserved = ["course.json", "draft.json", "review.json"].map((file, i) =>
    [join(root, file), JSON.stringify([course, draft, review][i])] as const);
  for (const [file, contents] of preserved) await writeFile(file, contents);
  const checkpoint = join(root, ".exam-studio", "checkpoint.json");
  const active = await readFile(checkpoint, "utf8");

  await assert.rejects(discoverSources(root, objectiveId, offline), /already covered/);
  await assert.rejects(confirmSources(root, gap, [best], offline), /Run discover first/);
  const proposal = await discoverSources(root, gap, run);
  assert.deepEqual(proposal.candidates.map(({ url }) => url), [best, supporting, unselected]);
  assert.match(proposal.candidates[0].rationale, /Title matches: latency/);
  assert.match(proposal.candidates[1].rationale, /Learn search excerpt matches: latency/);
  assert.deepEqual(await discoverSources(root, gap, offline), proposal);
  assert.equal(queries, 1);
  const refined = await discoverSources(root, gap, run, refinedQuery);
  assert.equal(refined.query, refinedQuery);
  assert.deepEqual(await discoverSources(root, gap, offline), refined);
  assert.deepEqual(fetches, []);
  await assert.rejects(confirmSources(root, gap, [], offline), /at least one proposed/);
  await assert.rejects(confirmSources(root, gap, [technicalUrl], offline), /only URLs shown/);

  await assert.rejects(confirmSources(root, gap, [supporting, best], run), /source unavailable/);
  await assert.rejects(discoverSources(root, gap, offline, "another search"), /saved source selection/);
  await assert.rejects(confirmSources(root, gap, [best], offline), /different saved selection/);
  outage = false;
  const selection = await confirmSources(root, gap, [best, supporting], run);
  assert.deepEqual(fetches, [best, supporting, supporting]);
  assert.deepEqual(selection.sources.map(({ url }) => url), [best, supporting]);
  assert.deepEqual(await confirmSources(root, gap, [best, supporting], offline), selection);
  for (const [file, contents] of [...preserved, [checkpoint, active]]) {
    assert.equal(await readFile(file, "utf8"), contents);
  }
  await writeFile(join(root, selection.sources[0].file), "modified");
  await assert.rejects(confirmSources(root, gap, [best, supporting], offline), /Evidence fingerprint mismatch/);
});
