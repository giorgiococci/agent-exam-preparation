---
name: review-learning-slice
description: Validate certification lesson claims and practice answers in a separate context before publishing a learning package.
---

# Review a learning slice

Inputs: package folder, evidence paths, `draft.json`, and the CLI's input digest.
Output: a `review.json` object satisfying `reviewSchema` in `src/contracts.ts`.

1. The coordinator runs `npm run studio -- review-input <folder>` and provides the
   digest to an independent reviewer. The reviewer must not have authored the draft.
2. For each module and question, verify objective alignment and citations. For a
   question, check uniqueness of the correct answer, ambiguity, distractors,
   difficulty, and near duplicates. For intermediate and advanced questions,
   require a scenario clue that separates the correct action from plausible
   alternatives; reject questions answerable just by spotting implausible
   wording. Confirm that supplementary citations
   support the specific example or tool behavior, not exam scope or Azure
   guarantees. Check that the selected sources support the lesson's main
   decisions, that broader real-world context is not presented as an exam
   requirement, and that uncheckpointed cross-references are not used as
   evidence. Approve only grounded items; otherwise
   return `revise` with a specific rationale. When the draft includes precise
   links, check that each anchor leads to the relevant claim. For a figure,
   check that the source references that asset and that the caption and alt
   text communicate its technical takeaway. Check that important omitted limits
   are signposted rather than implied not to exist.
   Separately test teaching depth: read the core explanation without opening
   its links or scored feedback. Use the worked input to reconstruct the
   decision or procedure and explain the expected outcome or trade-off.
   Return `revise` if a key term, step, or reason must be inferred or looked up,
   even when the factual claims and citations are correct. Identify the
   missing explanation in the rationale.
   For a case study, review all referenced questions with the shared materials.
   Check that every decision can be made from those materials and that one
   question does not reveal the answer to another before submission.
   Return a separate `flashcard` decision for each card. Verify that it
   recalls one useful idea taught in its lesson, that the answer stands on
   its own, and that its citation supports the answer and any example.
3. The coordinator saves the verbatim structured decisions with the reviewed input
   digest. Publishing requires both independent approval and the learner's explicit
   approval of the reviewed draft.
   A changed draft or checkpoint needs a fresh review.
