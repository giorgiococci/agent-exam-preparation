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
   exam scope or Azure guarantees.
2. Teach the concepts, decisions, trade-offs, limitations, and a worked scenario
   in original prose. Cite technical source IDs per section; distinguish examples
   and suggested practices from documented facts. Add `sectionLinks` to exact,
   verified heading anchors when available. If operationally relevant limits
   are omitted for brevity, name them and point to the section that explains them.
   Add a `figure` from a cited Microsoft Learn page only when it clarifies the
   lesson. Use its official relative media path, descriptive alt text, and a
   caption that conveys the takeaway even without the image. Do not copy the asset.
   If a guided exercise helps, keep it separate from scored practice and mark it
   as a simulation. Provide all inputs and the worked solution in the lesson.
   Use formatted example blocks for structured data or logs. Do not require an
   Azure subscription, live resources, credentials, or command execution.
3. Write scenario questions with one defensible answer, distinct options, an
   explanation per option, and cited evidence. Never reproduce real test items.
   Deep-link the explanation to its evidence when a precise anchor is available.
   Set `origin` to `ai-generated` and use the schema's difficulty vocabulary.
4. Keep existing item IDs for unchanged content. If revising a single objective,
   preserve unrelated modules and questions. Do not edit `review.json`.
