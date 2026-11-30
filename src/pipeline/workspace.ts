import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { z } from "zod";
import { blueprintSchema, courseSchema, draftSchema, evidenceUrl, examId, learnUrl, reviewSchema, sha256, sourceSchema } from "../contracts.ts";
import type { Course, Draft, Review } from "../contracts.ts";
import { extractBlueprint, hash } from "./blueprint.ts";
import type { SearchHit, SourceProvider } from "./learn.ts";

const requestSchema = z.strictObject({
  code: examId, query: z.string().trim().min(1).optional(), urls: z.array(evidenceUrl),
});
const checkpointSchema = z.strictObject({
  request: requestSchema,
  documents: z.array(sourceSchema),
  sourceUrls: z.array(evidenceUrl).optional(),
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
async function optionalJson<T>(file: string, schema: z.ZodType<T>): Promise<T | undefined> {
  try { return schema.parse(await readJson(file)); }
  catch (error) {
    if (!missing(error)) throw error;
    return undefined;
  }
}

const isTechnicalUrl = (url: string) => !new URL(url).pathname.toLowerCase().includes("/credentials/");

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
      await verifyEvidence(root, state.documents);
      return { ...state, blueprint };
    }
  }

  return getProvider(async (provider) => {
    const save = () => writeJson(file, state);
    async function document(rawUrl: string, credential = false) {
      const url = evidenceUrl.parse(rawUrl);
      const cached = state.documents.find((entry) => entry.url === url);
      if (cached) {
        const markdown = await readFile(evidenceFile(root, cached.id, cached.digest), "utf8");
        if (hash(markdown) !== cached.digest) throw new Error(`Evidence fingerprint mismatch: ${cached.url}.`);
        return { source: cached, markdown };
      }
      const result = credential ? await provider.fetchCredential(url) : await provider.fetch(url);
      if (result.source.url !== url || result.source.digest !== hash(result.markdown)) {
        throw new Error(`Invalid evidence returned for ${url}.`);
      }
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
    state.blueprint = blueprint;
    await save();
    if (!state.sourceUrls) {
      const query = request.query ?? (!request.urls.length ? `${blueprint.title}: technical documentation and tutorials` : undefined);
      const matches = query ? [...new Set((await provider.search(query)).flatMap(({ url }) => {
        const match = learnUrl.safeParse(url);
        return match.success && isTechnicalUrl(match.data) ? [match.data] : [];
      }))].slice(0, 3) : [];
      if (query && !matches.length) console.warn("Microsoft Learn search found no eligible technical source URLs.");
      state.sourceUrls = [...new Set([...request.urls, ...matches])];
      await save();
    }
    for (const url of state.sourceUrls) await document(url);
    return { ...state, blueprint };
  });
}

async function verifyEvidence(root: string, documents: Checkpoint["documents"]) {
  for (const source of documents) {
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
  await verifyEvidence(root, state.documents);
  return { ...state, blueprint: state.blueprint };
}

export async function evidence(root: string) {
  const state = await readyState(root);
  return {
    blueprint: state.blueprint,
    sources: state.documents.map((source) => sourceWithPath(root, source)),
  };
}

const sourceWithPath = (root: string, source: Checkpoint["documents"][number]) =>
  ({ ...source, file: relative(root, evidenceFile(root, source.id, source.digest)) });

const proposalSchema = z.strictObject({
  examId, blueprintRevision: sha256, objectiveId: z.string(), title: z.string(), group: z.string(), domain: z.string(),
  query: z.string(), candidates: z.array(z.strictObject({ url: learnUrl, title: z.string(), rationale: z.string() })).min(1).max(5),
});
const selectionSchema = z.strictObject({
  proposalDigest: sha256, urls: z.array(learnUrl).min(1), documents: z.array(sourceSchema),
});
type Proposal = z.infer<typeof proposalSchema>;
type ProviderRunner<T> = (callback: (provider: SourceProvider) => Promise<T>) => Promise<T>;

async function discoveryContext(root: string, objectiveId: string) {
  const state = await readyState(root);
  const { blueprint } = state;
  if (blueprint.status !== "schedulable") throw new Error(`Exam status is ${blueprint.status}; verify the official credential first.`);
  const domain = blueprint.domains.find(({ objectives }) => objectives.some(({ id }) => id === objectiveId));
  const objective = domain?.objectives.find(({ id }) => id === objectiveId);
  if (!domain || !objective) throw new Error(`Unknown objective for ${blueprint.examId}: ${objectiveId}.`);
  const published = await optionalJson(join(root, "course.json"), courseSchema);
  if (published && published.examId !== blueprint.examId) throw new Error("Published course and prepared blueprint exam IDs differ.");
  if (published?.coverage.some(({ objectiveId: id, status }) => id === objectiveId && status === "covered")) {
    throw new Error(`Objective is already covered: ${objective.title}.`);
  }
  const folder = join(root, ".exam-studio", "discovery", hash(`${blueprint.revision}:${objectiveId}`).slice(0, 24));
  const proposal = await optionalJson(join(folder, "proposal.json"), proposalSchema);
  if (proposal && (proposal.examId !== blueprint.examId || proposal.blueprintRevision !== blueprint.revision
    || proposal.objectiveId !== objective.id)) throw new Error("The saved proposal belongs to a different blueprint or objective.");
  return { state, objective, domain, folder, proposal };
}

const words = (value: string) => new Set(value.toLowerCase().match(/[a-z0-9]+/g) ?? []);
const genericWords = words("a an analyze and as by configure create deploy detect for from implement in manage model models of on or review the to use using with");

function rankCandidates(title: string, hits: SearchHit[]): Proposal["candidates"] {
  const terms = [...words(title)].filter((term) => !genericWords.has(term));
  if (!terms.length) throw new Error("The objective has no search terms to rank sources by.");
  const ranked = hits.flatMap((hit) => {
    const parsed = learnUrl.safeParse(hit.url);
    if (!parsed.success || !isTechnicalUrl(parsed.data) || !hit.title.trim()) return [];
    const path = new URL(parsed.data).pathname;
    const heading = words(hit.title);
    const slug = words(path);
    const excerpt = words(hit.excerpt);
    const inTitle = terms.filter((term) => heading.has(term));
    const inUrl = terms.filter((term) => !heading.has(term) && slug.has(term));
    const inExcerpt = terms.filter((term) => !heading.has(term) && !slug.has(term) && excerpt.has(term));
    const score = 4 * inTitle.length + 2 * inUrl.length + inExcerpt.length;
    const rationale = [
      inTitle.length ? `Title matches: ${inTitle.join(", ")}.` : "",
      inUrl.length ? `URL matches: ${inUrl.join(", ")}.` : "",
      inExcerpt.length ? `Learn search excerpt matches: ${inExcerpt.join(", ")}.` : "",
    ].filter(Boolean).join(" ");
    return score ? [{ url: parsed.data, title: hit.title.trim(), path, score, rationale }] : [];
  }).sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return ranked.filter(({ path }) => {
    if (seen.has(path)) return false;
    seen.add(path);
    return true;
  }).slice(0, 5).map(({ url, title, rationale }) => ({ url, title, rationale }));
}

export async function discoverSources(root: string, objectiveId: string, getProvider: ProviderRunner<SearchHit[]>, publicQuery?: string) {
  const { state, objective, domain, folder, proposal } = await discoveryContext(root, objectiveId);
  const file = join(folder, "proposal.json");
  const refined = z.string().trim().min(1).max(500).optional().parse(publicQuery);
  if (proposal) {
    if (!refined || proposal.query === refined) return { ...proposal, file: relative(root, file) };
    if (await optionalJson(join(folder, "selection.json"), selectionSchema)) {
      throw new Error("Cannot replace a proposal with a saved source selection.");
    }
  }
  const query = refined ?? `${objective.title}. ${objective.group}. ${domain.title}.`;
  const candidates = rankCandidates(objective.title, await getProvider((provider) => provider.search(query)));
  if (!candidates.length) throw new Error("Microsoft Learn returned no matching technical sources for this objective.");
  const next = proposalSchema.parse({
    examId: state.blueprint.examId, blueprintRevision: state.blueprint.revision, objectiveId,
    title: objective.title, group: objective.group, domain: domain.title, query, candidates,
  });
  await writeJson(file, next);
  return { ...next, file: relative(root, file) };
}

export async function confirmSources(root: string, objectiveId: string, selected: string[], getProvider: ProviderRunner<void>) {
  const { state, folder, proposal } = await discoveryContext(root, objectiveId);
  if (!proposal) throw new Error("Run discover first and choose URLs from the saved proposal.");
  const selectedUrls = new Set(z.array(learnUrl).min(1, "Choose at least one proposed --source URL.").parse(selected));
  const urls = proposal.candidates.map(({ url }) => url).filter((url) => selectedUrls.has(url));
  if (urls.length !== selectedUrls.size) throw new Error("Confirm only URLs shown in the saved proposal.");
  const file = join(folder, "selection.json");
  const proposalDigest = hash(JSON.stringify(proposal));
  const saved = await optionalJson(file, selectionSchema);
  if (saved && (saved.proposalDigest !== proposalDigest || JSON.stringify(saved.urls) !== JSON.stringify(urls))) {
    throw new Error("This proposal already has a different saved selection. Repeat the original selection to resume.");
  }
  const selection = saved ?? { proposalDigest, urls, documents: [] };
  if (selection.documents.some(({ url }) => !urls.includes(url))
    || new Set(selection.documents.map(({ url }) => url)).size !== selection.documents.length) {
    throw new Error("Saved evidence does not match the confirmed URLs.");
  }
  await verifyEvidence(root, selection.documents);
  const save = () => writeJson(file, selection);
  if (!saved) await save();
  for (const url of urls) {
    if (selection.documents.some((source) => source.url === url)) continue;
    const cached = state.documents.find((source) => source.url === url);
    if (cached) {
      selection.documents.push(cached);
      await save();
    }
  }
  const pending = urls.filter((url) => !selection.documents.some((source) => source.url === url));
  if (pending.length) await getProvider(async (provider) => {
    for (const url of pending) {
      const { source, markdown } = await provider.fetch(url);
      if (source.url !== url || source.digest !== hash(markdown)) throw new Error(`Invalid evidence returned for ${url}.`);
      await writeAtomic(evidenceFile(root, source.id, source.digest), markdown);
      selection.documents.push(source);
      await save();
    }
  });
  return {
    objectiveId, proposalDigest, file: relative(root, file),
    sources: urls.map((url) => {
      const source = selection.documents.find((item) => item.url === url);
      if (!source) throw new Error(`No checkpointed evidence for ${url}.`);
      return sourceWithPath(root, source);
    }),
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
  const figureSourceIds = new Set(sources.filter((source) =>
    source.publisher === "Microsoft Learn" && technicalSourceIds.has(source.id)).map(({ id }) => id));
  const known = new Set<string>();
  const covered = new Set(draft.modules.map(({ objectiveId }) => objectiveId));
  const normalizedPrompts = new Set<string>();
  const questionsById = new Map(draft.questions.map((question) => [question.id, question]));
  const caseQuestionIds = new Set<string>();
  const decisions = new Map<string, Review["decisions"][number]>();
  for (const decision of review.decisions) {
    const key = `${decision.kind}:${decision.id}`;
    if (decisions.has(key)) errors.push(`Duplicate review decision ${key}.`);
    decisions.set(key, decision);
  }
  function check(kind: Review["decisions"][number]["kind"], item: { id: string; objectiveId: string }, groups: {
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
      if (figure && (!refs.includes(figure.sourceId) || !figureSourceIds.has(figure.sourceId))) {
        errors.push(`${key} has a figure without a cited technical source from Microsoft Learn.`);
      }
    }
    if (decisions.get(key)?.verdict !== "approved") errors.push(`${key} lacks an independent approval.`);
  }
  for (const module of draft.modules) {
    check("module", module, [
      ...module.sections, ...(module.exercise ? [module.exercise] : []), ...(module.caseStudy ? [module.caseStudy] : []),
    ]);
    for (const card of module.flashcards ?? []) {
      check("flashcard", { id: card.id, objectiveId: module.objectiveId }, [card]);
    }
    for (const id of module.caseStudy?.questionIds ?? []) {
      if (questionsById.get(id)?.objectiveId !== module.objectiveId) {
        errors.push(`${module.id} case study requires a question from its own objective: ${id}.`);
      }
      if (caseQuestionIds.has(id)) errors.push(`Case study question is used more than once: ${id}.`);
      caseQuestionIds.add(id);
    }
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
