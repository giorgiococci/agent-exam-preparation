import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { z } from "zod";
import { blueprintSchema, courseSchema, draftSchema, examId, learnUrl, reviewSchema, sourceSchema } from "../contracts.ts";
import type { Course, Draft, Review } from "../contracts.ts";
import { extractBlueprint, hash } from "./blueprint.ts";
import type { SourceProvider } from "./learn.ts";

const requestSchema = z.strictObject({
  code: examId, query: z.string().trim().min(1).optional(), urls: z.array(learnUrl),
});
const checkpointSchema = z.strictObject({
  request: requestSchema,
  documents: z.array(sourceSchema),
  sourceUrls: z.array(learnUrl).optional(),
  blueprint: blueprintSchema.optional(),
});
type Checkpoint = z.infer<typeof checkpointSchema>;
type Ready = Checkpoint & { blueprint: NonNullable<Checkpoint["blueprint"]> };

const checkpointFile = (root: string) => join(root, ".exam-studio", "checkpoint.json");
const evidenceFile = (root: string, id: string, digest: string) => join(root, ".exam-studio", "sources", `${id}-${digest}.md`);

async function writeAtomic(file: string, data: string) {
  await mkdir(dirname(file), { recursive: true });
  const pending = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(pending, data, { encoding: "utf8", flag: "wx" });
    await rename(pending, file);
  } finally {
    await rm(pending, { force: true });
  }
}

const writeJson = (file: string, value: unknown) => writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(file, "utf8"));
const missing = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

export async function prepare(
  root: string, input: z.input<typeof requestSchema>, refresh: boolean, getProvider: (callback: (p: SourceProvider) => Promise<Ready>) => Promise<Ready>,
) {
  const request = requestSchema.parse(input);
  const file = checkpointFile(root);
  let state: Checkpoint = { request, documents: [] };
  if (!refresh) {
    try {
      state = checkpointSchema.parse(await readJson(file));
    } catch (error) {
      if (!missing(error)) throw error;
    }
    if (JSON.stringify(request) !== JSON.stringify(state.request)) {
      throw new Error("The request differs from the saved checkpoint. Repeat the original arguments or use --refresh.");
    }
    if (state.blueprint && state.sourceUrls?.every((url) => state.documents.some((doc) => doc.url === url))) {
      const { blueprint } = state;
      await verifyEvidence(root, state);
      return { ...state, blueprint };
    }
  }

  return getProvider(async (provider) => {
    const save = () => writeJson(file, state);
    async function document(rawUrl: string, credential = false) {
      const url = learnUrl.parse(rawUrl);
      const cached = state.documents.find((entry) => entry.url === url);
      if (cached) {
        const markdown = await readFile(evidenceFile(root, cached.id, cached.digest), "utf8");
        if (hash(markdown) !== cached.digest) throw new Error(`Evidence fingerprint mismatch: ${cached.url}.`);
        return { source: cached, markdown };
      }
      const result = credential ? await provider.fetchCredential(url) : await provider.fetch(url);
      await writeAtomic(evidenceFile(root, result.source.id, result.source.digest), result.markdown);
      state.documents.push(result.source);
      await save();
      return result;
    }

    await save();
    const guide = await document(`https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/${request.code.toLowerCase()}`);
    const credentialLink = guide.markdown.match(/\[how to earn the certification\]\(([^ )]+)\)/i)?.[1];
    if (!credentialLink) throw new Error("The study guide does not link to an official credential page.");
    const credentialUrl = learnUrl.parse(new URL(credentialLink, guide.source.url).href);
    const credential = await document(credentialUrl, true);
    const blueprint = extractBlueprint(request.code, guide.source, guide.markdown, credential.source, credential.markdown);
    const allowed = (url: string) => ![guide.source.url, credentialUrl].includes(url)
      && !new URL(url).pathname.includes("/credentials/");
    state.blueprint = blueprint;
    await save();
    if (!state.sourceUrls) {
      const query = request.query ?? (!request.urls.length ? `${blueprint.title}: technical documentation and tutorials` : undefined);
      const matches = query ? (await provider.search(query)).filter(allowed).slice(0, 3) : [];
      if (query && !matches.length) console.warn("Microsoft Learn search found no eligible technical source URLs.");
      state.sourceUrls = [...new Set([...request.urls, ...matches])];
      await save();
    }
    for (const url of state.sourceUrls) await document(url);
    return { ...state, blueprint };
  });
}

async function verifyEvidence(root: string, state: Checkpoint) {
  for (const source of state.documents) {
    const markdown = await readFile(evidenceFile(root, source.id, source.digest), "utf8");
    if (hash(markdown) !== source.digest) throw new Error(`Evidence fingerprint mismatch: ${source.url}.`);
  }
}

async function readyState(root: string): Promise<Ready> {
  const state = checkpointSchema.parse(await readJson(checkpointFile(root)));
  if (!state.blueprint || !state.sourceUrls
    || !state.sourceUrls.every((url) => state.documents.some((doc) => doc.url === url))) {
    throw new Error("The retrieval checkpoint is incomplete. Resume prepare before authoring or publishing.");
  }
  await verifyEvidence(root, state);
  return { ...state, blueprint: state.blueprint };
}

export async function evidence(root: string) {
  const state = await readyState(root);
  return {
    blueprint: state.blueprint,
    sources: state.documents.map((source) => ({
      ...source, file: relative(root, evidenceFile(root, source.id, source.digest)),
    })),
  };
}

export const inputDigest = (state: Ready, draft: Draft) =>
  hash(JSON.stringify({
    blueprint: blueprintSchema.parse(state.blueprint),
    sources: state.documents.map((source) => sourceSchema.parse(source)),
    draft: draftSchema.parse(draft),
  }));

export function assembleCourse(state: Ready, draft: Draft, review: Review): Course {
  const { blueprint, documents: sources } = state;
  const errors: string[] = [];
  const expectedDigest = inputDigest(state, draft);
  if (review.inputDigest !== expectedDigest) errors.push("Review does not match the current draft and evidence.");
  if (review.reviewer.toLowerCase() === draft.author.toLowerCase()) errors.push("Author and reviewer must be different.");
  if (draft.examId !== blueprint.examId) errors.push("Draft and blueprint exam IDs differ.");
  if (blueprint.status !== "schedulable") errors.push(`Exam status is ${blueprint.status}; review the official credential page before publishing.`);

  const objectives = blueprint.domains.flatMap((domain) => domain.objectives);
  const objectiveIds = new Set(objectives.map(({ id }) => id));
  const sourceIds = new Set(sources.map(({ id }) => id));
  const technicalSourceIds = new Set(sources.filter((source) =>
    source.url !== blueprint.guideUrl && source.url !== blueprint.credentialUrl).map(({ id }) => id));
  const known = new Set<string>();
  const covered = new Set(draft.modules.map(({ objectiveId }) => objectiveId));
  const normalizedPrompts = new Set<string>();
  const decisions = new Map<string, Review["decisions"][number]>();
  for (const decision of review.decisions) {
    const key = `${decision.kind}:${decision.id}`;
    if (decisions.has(key)) errors.push(`Duplicate review decision ${key}.`);
    decisions.set(key, decision);
  }
  function check(kind: "module" | "question", item: { id: string; objectiveId: string }, groups: {
    sourceIds: string[]; sectionLinks?: { sourceId: string }[]; figure?: { sourceId: string };
  }[]) {
    const key = `${kind}:${item.id}`;
    if (known.has(key)) errors.push(`Duplicate ${key}.`);
    known.add(key);
    if (!objectiveIds.has(item.objectiveId)) errors.push(`${key} has an unknown objective.`);
    for (const { sourceIds: refs, sectionLinks, figure } of groups) {
      if (refs.some((ref) => !sourceIds.has(ref))) errors.push(`${key} has an unknown citation.`);
      if (!refs.some((ref) => technicalSourceIds.has(ref))) errors.push(`${key} requires a technical citation.`);
      if (sectionLinks?.some((link) => !refs.includes(link.sourceId))) {
        errors.push(`${key} has a section link outside its citations.`);
      }
      if (figure && (!refs.includes(figure.sourceId) || !technicalSourceIds.has(figure.sourceId))) {
        errors.push(`${key} has a figure without a cited technical source.`);
      }
    }
    if (decisions.get(key)?.verdict !== "approved") errors.push(`${key} lacks an independent approval.`);
  }
  for (const module of draft.modules) {
    check("module", module, module.exercise ? [...module.sections, module.exercise] : module.sections);
  }
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  for (const question of draft.questions) {
    check("question", question, [question]);
    if (!covered.has(question.objectiveId)) errors.push(`${question.id} has no learning module.`);
    const normalized = normalize(question.prompt);
    if (normalizedPrompts.has(normalized)) errors.push(`Duplicate question prompt: ${question.id}.`);
    normalizedPrompts.add(normalized);
    const options = new Set(question.options.map(({ id }) => id));
    if (options.size !== question.options.length
      || new Set(question.options.map(({ text }) => normalize(text))).size !== question.options.length
      || !options.has(question.correctOptionId)) errors.push(`Invalid answer options in ${question.id}.`);
  }
  for (const key of decisions.keys()) if (!known.has(key)) errors.push(`Review decision has no draft item: ${key}.`);
  if (errors.length) throw new Error(`Publication blocked:\n- ${errors.join("\n- ")}`);
  const coverage = objectives.map(({ id }) => ({
    objectiveId: id, status: covered.has(id) ? "covered" : "gap",
  }));
  return courseSchema.parse({
    ...draft, blueprint, sources, coverage, review,
    revision: hash(JSON.stringify({ inputDigest: expectedDigest, review })),
  });
}

export async function reviewInput(root: string) {
  const state = await readyState(root);
  const draft = draftSchema.parse(await readJson(join(root, "draft.json")));
  return { examId: draft.examId, inputDigest: inputDigest(state, draft) };
}

export async function publish(root: string) {
  const state = await readyState(root);
  const draft = draftSchema.parse(await readJson(join(root, "draft.json")));
  const review = reviewSchema.parse(await readJson(join(root, "review.json")));
  const course = assembleCourse(state, draft, review);
  const release = join(root, "releases", `${course.revision}.json`);
  const data = `${JSON.stringify(course, null, 2)}\n`;
  try {
    if (await readFile(release, "utf8") !== data) throw new Error(`An existing immutable release differs: ${release}`);
  } catch (error) {
    if (!missing(error)) throw error;
    await writeAtomic(release, data);
  }
  await writeAtomic(join(root, "course.json"), data);
  return course;
}
