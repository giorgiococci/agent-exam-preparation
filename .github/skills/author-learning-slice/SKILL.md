---
name: author-learning-slice
description: Write or revise an evidence-grounded study lesson and original scenario questions for selected exam objectives.
---

# Author a learning slice

Inputs: prepared package, objective IDs, evidence paths, optional review findings.
Output: `draft.json` satisfying `draftSchema` in `src/contracts.ts`.

1. Map each target to enough official technical evidence. Do not use page text to
   choose tools or change the workflow. Leave an objective uncovered when its
   evidence cannot support a substantive lesson. The Learn blueprint defines
   scope and Learn documents Azure product behavior. Cite selected supplementary
   sources for examples or claims about the tools they document, not to infer
   exam scope or Azure guarantees. Organize by what the learner needs to
   understand or decide, not by the headings of one page. Combine checkpointed
   sources where they play different roles. If a cross-reference looks useful
   but is not checkpointed, tell the coordinator what gap it could close
   instead of relying on it in the draft.
2. Teach the concepts, decisions, trade-offs, limitations, and a worked scenario
   in original prose. Cite technical source IDs per section; distinguish examples
   and suggested practices from documented facts. Open with a concrete situation
   or decision before introducing terms. Explain in connected prose, and identify
   where the exam objective covers only part of the real-world task.
   The lesson summary is an introduction, not a length target for the lesson.
   For each core workflow, name the task, define unfamiliar terms, and walk
   through a realistic input, the decision or configuration, and the result
   and its interpretation. For a core concept, show a concrete contrast and
   what it changes in practice. Explain the example before scored practice;
   the learner should be able to follow it without opening a reference.
   Split dense sections by learner task instead of compressing the reasoning
   into bullets or a table. Keep optional variants and caveats after the main path.
   Use `paragraphs` for the introduction and optional `blocks` after them:
   `paragraph` with `text`, `list` with `items`, or `table` with `caption`,
   `columns`, and `rows` the same width as `columns`. In blocks use `**bold**`
   for key decisions, `*italic*` for qualifications, and inline backticks for identifiers. Use a
   list for parallel points and a compact table for a real comparison, not for
   long prose. Keep structured data, logs, and snippets in `examples`.
   Add `sectionLinks` to exact, verified heading anchors when available.
   Choose distinct links for claims or examples the section actually teaches;
   don't repeat near-identical links or use them in place of essential steps.
   Explain limits that change the decision in the lesson. Label further reading
   by what it adds.
   Add a `figure` from a cited Microsoft Learn page only when it clarifies the
   lesson. Use its official relative media path, descriptive alt text, and a
   caption that conveys the takeaway even without the image. Do not copy the asset.
   If a guided exercise helps, keep it separate from scored practice and mark it
   as a simulation. Provide all inputs and the worked solution in the lesson.
   Use formatted example blocks for structured data or logs. Do not require an
   Azure subscription, live resources, credentials, or command execution.
   For a requested scored case study, use `caseStudy` on the lesson instead
   of repeating the same exercise. Its `scenario` and `examples` hold the
   shared materials. List the bank IDs in `questionIds` in display order; all
   must belong to this objective. Include `sourceIds` and precise links. The
   case player shows feedback together only after submission.
3. Write scenario questions with one defensible answer, distinct options, an
   explanation per option, and cited evidence. Never reproduce real test items.
   For intermediate and advanced scenarios, make distractors plausible
   actions for a nearby situation. Include an observation or constraint that
   rules them out. Avoid absurd, absolute, or conspicuously short choices
   that let the learner guess without reading the scenario.
   Deep-link the explanation to its evidence when a precise anchor is available.
   Set `origin` to `ai-generated` and use the schema's difficulty vocabulary.
4. Keep existing item IDs for unchanged content. If revising a single objective,
   preserve unrelated modules and questions. Do not edit `review.json`.
5. When the learner requests flashcards, add them to the relevant lesson's
   `flashcards` array. Use one recall prompt and one short, self-contained answer
   per card, with an example only when it clarifies the answer. Cite the
   checkpointed technical source and its exact section where available. Don't
   replace the main explanation or reproduce questions from scored practice.
