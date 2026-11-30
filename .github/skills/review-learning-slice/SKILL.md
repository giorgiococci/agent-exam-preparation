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
   difficulty, and near duplicates. Confirm that supplementary citations
   support the specific example or tool behavior, not exam scope or Azure
   guarantees. Approve only grounded items; otherwise
   return `revise` with a specific rationale. When the draft includes precise
   links, check that each anchor leads to the relevant claim. For a figure,
   check that the source references that asset and that the caption and alt
   text communicate its technical takeaway. Check that important omitted limits
   are signposted rather than implied not to exist.
3. The coordinator saves the verbatim structured decisions with the reviewed input
   digest and invokes `npm run studio -- publish <folder>` only after approval.
   A changed draft or checkpoint needs a fresh review.
