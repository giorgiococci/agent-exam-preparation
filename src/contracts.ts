import { z } from "zod";

const text = z.string().trim().min(1);
export const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
export const examId = z.string().regex(/^[A-Z]{2,6}-\d{2,4}$/);
const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const dateTime = z.iso.datetime();
export const learnUrl = z.url({ protocol: /^https$/, hostname: /^learn\.microsoft\.com$/ })
  .refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password && !url.port;
  }, "Expected a public Microsoft Learn URL")
  .transform((value) => {
    const url = new URL(value);
    url.hash = "";
    if (!/^\/[a-z]{2}(?:-[a-z]{2,4})?\//i.test(url.pathname)) url.pathname = `/en-us${url.pathname}`;
    return url.href;
  });

const supplementaryUrl = (hostname: RegExp, pathname: RegExp, message: string) =>
  z.url({ protocol: /^https$/, hostname })
    .refine((value) => {
      const url = new URL(value);
      return !url.username && !url.password && !url.port && !url.search && pathname.test(url.pathname);
    }, message)
    .transform((value) => {
      const url = new URL(value);
      url.hash = "";
      return url.href;
    });

export const azureExamplesUrl = supplementaryUrl(/^github\.com$/,
  /^\/Azure\/azureml-examples\/blob\/(?:main|[a-f0-9]{40})\/(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.md$/,
  "Expected a Markdown file in the official Azure ML Examples repository.");
export const githubActionsDocsUrl = supplementaryUrl(/^docs\.github\.com$/,
  /^\/en\/actions\/(?:[a-z0-9-]+\/)+[a-z0-9-]+$/,
  "Expected an English GitHub Actions documentation article.");
export const evidenceUrl = z.union([learnUrl, azureExamplesUrl, githubActionsDocsUrl], {
  error: "Expected a public Microsoft Learn URL, Azure ML Examples Markdown file, or GitHub Actions Docs article.",
});

const objective = z.strictObject({ id, group: text, title: text });
const weight = z.strictObject({
  min: z.int().min(0).max(100),
  max: z.int().min(0).max(100),
}).refine(({ min, max }) => min <= max, "Minimum exceeds maximum");
const domain = z.strictObject({
  id, title: text, weight: weight.nullable(), objectives: z.array(objective).min(1),
});

export const blueprintSchema = z.strictObject({
  examId, title: text, language: z.literal("en-us"), guideUrl: learnUrl, credentialUrl: learnUrl,
  status: z.enum(["schedulable", "retired", "unverified"]),
  effective: text.nullable(), retrievedAt: dateTime, domains: z.array(domain).min(1), revision: sha256,
});
export const sourceSchema = z.discriminatedUnion("publisher", [
  z.strictObject({
    id, url: learnUrl, title: text, publisher: z.literal("Microsoft Learn"),
    retrievedVia: z.enum(["learn-mcp", "learn-credential-page"]), retrievedAt: dateTime, digest: sha256,
  }),
  z.strictObject({
    id, url: azureExamplesUrl, title: text, publisher: z.literal("Microsoft Azure"),
    retrievedVia: z.literal("azureml-examples"), retrievedAt: dateTime, digest: sha256,
  }),
  z.strictObject({
    id, url: githubActionsDocsUrl, title: text, publisher: z.literal("GitHub Docs"),
    retrievedVia: z.literal("github-docs"), retrievedAt: dateTime, digest: sha256,
  }),
]);
const sourceIds = z.array(id).min(1);
const sectionLinks = z.array(z.strictObject({ sourceId: id, anchor: id, label: text })).min(1).optional();
const exampleList = z.array(z.discriminatedUnion("format", [
  z.strictObject({ label: text, format: z.literal("json"), content: z.json() }),
  z.strictObject({ label: text, format: z.literal("text"), content: text }),
])).min(1);
const examples = exampleList.optional();
const figureSchema = z.strictObject({
  sourceId: id,
  path: z.string().regex(/^media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:png|jpe?g|webp)$/i),
  alt: text,
  caption: text,
});
const lessonBlock = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("paragraph"), text }),
  z.strictObject({ type: z.literal("list"), items: z.array(text).min(2) }),
  z.strictObject({ type: z.literal("table"), caption: text, columns: z.array(text).min(2),
    rows: z.array(z.array(text)).min(1) })
    .refine(({ columns, rows }) => rows.every((row) => row.length === columns.length),
      { message: "Every table row must match the column count.", path: ["rows"] }),
]);
const flashcardSchema = z.strictObject({
  id, prompt: text, answer: text, example: text.optional(), sourceIds, sectionLinks,
});
const moduleSchema = z.strictObject({
  id, objectiveId: id, title: text, summary: text,
  sections: z.array(z.strictObject({
    title: text, paragraphs: z.array(text).min(1), sourceIds, sectionLinks, examples, figure: figureSchema.optional(),
    blocks: z.array(lessonBlock).min(1).optional(),
  })).min(2),
  exercise: z.strictObject({
    title: text, scenario: text, examples, tasks: z.array(text).min(1),
    solution: z.array(text).min(1), sourceIds, sectionLinks,
  }).optional(),
  caseStudy: z.strictObject({
    title: text, scenario: text, examples: exampleList, questionIds: z.array(id).min(2), sourceIds, sectionLinks,
  }).optional(),
  flashcards: z.array(flashcardSchema).min(1).optional(),
});
export const questionSchema = z.strictObject({
  id, objectiveId: id, type: z.literal("single-choice"), origin: z.literal("ai-generated"),
  difficulty: z.enum(["foundation", "intermediate", "advanced"]), prompt: text,
  options: z.array(z.strictObject({ id, text, explanation: text })).min(3).max(6),
  correctOptionId: id, explanation: text, sourceIds, sectionLinks, examples,
});
const learningContent = {
  schemaVersion: z.literal(1), examId, author: text,
  modules: z.array(moduleSchema).min(1), questions: z.array(questionSchema).min(2),
};
export const draftSchema = z.strictObject(learningContent);
export const reviewSchema = z.strictObject({
  schemaVersion: z.literal(1), inputDigest: sha256, reviewer: text, reviewedAt: dateTime,
  decisions: z.array(z.strictObject({
    kind: z.enum(["module", "question", "flashcard"]), id, verdict: z.enum(["approved", "revise"]), rationale: text,
  })).min(1),
});
export const courseSchema = z.strictObject({
  ...learningContent, revision: sha256, blueprint: blueprintSchema, sources: z.array(sourceSchema).min(1),
  coverage: z.array(z.strictObject({ objectiveId: id, status: z.enum(["covered", "gap"]) })).min(1),
  review: reviewSchema,
});

export type Blueprint = z.infer<typeof blueprintSchema>;
export type Source = z.infer<typeof sourceSchema>;
export type Draft = z.infer<typeof draftSchema>;
export type Review = z.infer<typeof reviewSchema>;
export type Course = z.infer<typeof courseSchema>;
export type Question = z.infer<typeof questionSchema>;
export type LessonBlock = z.infer<typeof lessonBlock>;
export type Flashcard = z.infer<typeof flashcardSchema>;
