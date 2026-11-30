import { z } from "zod";
import { examId, sha256 } from "../contracts.ts";
import type { Course, Flashcard, Question } from "../contracts.ts";

const itemId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const answerMap = z.record(itemId, itemId);
const attempt = z.strictObject({
  id: z.uuid(), revision: sha256, questions: z.array(itemId).min(1), answers: answerMap,
  flags: z.array(itemId), position: z.int().nonnegative(), deadline: z.int().positive(),
}).refine((value) => value.position < value.questions.length
  && new Set(value.questions).size === value.questions.length
  && [...Object.keys(value.answers), ...value.flags].every((id) => value.questions.includes(id)));
const result = z.strictObject({
  id: z.uuid(), revision: sha256, submittedAt: z.int().positive(), expired: z.boolean(),
  answers: answerMap, questions: z.array(itemId).min(1), correct: z.int().nonnegative(),
}).refine((value) => value.correct <= value.questions.length && new Set(value.questions).size === value.questions.length
  && Object.keys(value.answers).every((id) => value.questions.includes(id)));
const reviewIntervals = [1, 3, 7, 14, 30].map((days) => days * 86_400_000);
const cardReview = z.strictObject({
  level: z.int().min(0).max(reviewIntervals.length), dueAt: z.int().positive(),
});
export const progressSchema = z.strictObject({
  schemaVersion: z.literal(1), examId, completed: z.array(itemId),
  practice: z.record(itemId, z.strictObject({ answered: z.int().positive(), correct: z.int().nonnegative() })
    .refine((stat) => stat.correct <= stat.answered)),
  active: attempt.nullable(), results: z.array(result),
  flashcards: z.record(itemId, cardReview).optional(),
});
export type Progress = z.infer<typeof progressSchema>;
export type Attempt = z.infer<typeof attempt>;
export type ExamResult = z.infer<typeof result>;

export function rateFlashcard(previous: z.infer<typeof cardReview> | undefined, remembered: boolean, now: number) {
  const level = remembered ? Math.min((previous?.level ?? 0) + 1, reviewIntervals.length) : 0;
  return { level, dueAt: now + (level === 0 ? 10 * 60_000 : reviewIntervals[level - 1]) };
}

export function dueFlashcards<T extends { card: Flashcard }>(deck: T[], progress: Progress["flashcards"], now: number) {
  const dueAt = (id: string) => progress && Object.hasOwn(progress, id) ? progress[id].dueAt : now;
  return deck.filter(({ card }) => dueAt(card.id) <= now)
    .sort((a, b) => dueAt(a.card.id) - dueAt(b.card.id));
}

export const initialProgress = (code: string): Progress => ({
  schemaVersion: 1, examId: code, completed: [], practice: {}, active: null, results: [],
});

export function readProgress(raw: string, course: Course): Progress {
  const parsed = progressSchema.parse(JSON.parse(raw));
  if (parsed.examId !== course.examId) throw new Error("This progress belongs to a different exam.");
  for (const entry of [parsed.active, ...parsed.results]) {
    if (!entry || entry.revision !== course.revision) continue;
    for (const id of entry.questions) {
      const question = course.questions.find((item) => item.id === id);
      if (!question || (entry.answers[id] && !question.options.some((option) => option.id === entry.answers[id]))) {
        throw new Error("Progress references invalid questions or answers for this course release.");
      }
    }
    if ("correct" in entry && grade(course.questions, entry.questions, entry.answers) !== entry.correct) {
      throw new Error("The stored score does not match the stored answers.");
    }
  }
  return parsed;
}

export function startExam(course: Course, count: number, minutes: number, now: number): Attempt {
  const pool = standaloneQuestions(course).map(({ id }) => id);
  if (!Number.isInteger(count) || count < 1 || count > pool.length
    || !Number.isInteger(minutes) || minutes < 1 || minutes > 120) {
    throw new Error("Choose a valid exam question count and duration.");
  }
  for (let index = pool.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swap]] = [pool[swap], pool[index]];
  }
  return {
    id: crypto.randomUUID(), revision: course.revision, questions: pool.slice(0, count),
    answers: {}, flags: [], position: 0, deadline: now + minutes * 60_000,
  };
}

export function standaloneQuestions(course: Course) {
  const caseIds = new Set(course.modules.flatMap(({ caseStudy }) => caseStudy?.questionIds ?? []));
  return course.questions.filter(({ id }) => !caseIds.has(id));
}

function grade(bank: Question[], ids: string[], answers: Record<string, string>) {
  const keys = new Map(bank.map((question) => [question.id, question.correctOptionId]));
  return ids.filter((id) => keys.has(id) && answers[id] === keys.get(id)).length;
}

export function finishExam(course: Course, current: Attempt, now: number): ExamResult {
  if (current.revision !== course.revision) throw new Error("Cannot score an attempt from another release.");
  return {
    id: current.id, revision: current.revision, questions: current.questions, answers: current.answers,
    submittedAt: now, expired: now >= current.deadline,
    correct: grade(course.questions, current.questions, current.answers),
  };
}
