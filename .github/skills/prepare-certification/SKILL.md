---
name: prepare-certification
description: Resolve a Microsoft exam blueprint and checkpoint official sources for a new or refreshed certification learning package.
compatibility: Requires Node.js 22.18 or later and access to Microsoft Learn.
---

# Prepare a certification

Inputs: exam identifier, package folder, optional public Microsoft Learn URLs or
technical search query. The output is a retrieval checkpoint in the package's
`.exam-studio` directory.

1. Use `npm run studio -- prepare <exam-id> <folder>` and add `--source` for each
   supplied Learn URL or `--query` for a topic-specific public search. Never put
   confidential or personal information into a search or URL.
2. Read `npm run studio -- evidence <folder>` for the official blueprint, source
   fingerprints, and evidence file paths. Confirm that at least one technical
   source directly supports the selected objective. Do not invent dates, weights,
   or objectives, or continue with an unverified credential.
3. On retry, repeat the original arguments to resume. Use `--refresh` when the
   user requests current evidence or when the source-selection inputs change.
   A refresh requires a new review; it does not replace a published course.
