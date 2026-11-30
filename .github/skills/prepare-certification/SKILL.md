---
name: prepare-certification
description: Resolve a Microsoft exam blueprint and checkpoint official sources for a new or refreshed certification learning package.
compatibility: Requires Node.js 22.18 or later and access to Microsoft Learn.
---

# Prepare a certification

## Discover sources for an uncovered objective

Inputs: an already prepared package and an official objective ID. This workflow
does not create or change a draft, review, or published release.

1. Use `npm run studio -- evidence <folder>` and the published coverage map, if
   present, to identify an uncovered objective. State the objective in scope.
2. Run `npm run studio -- discover <folder> <objective-id>`. Present the URLs
   and reasons for the ranking as a shortlist, not as verified coverage. If
   the shortlist is too broad, rerun with `--query "<public technical query>"`
   derived from the official objective. Never include private information.
3. Wait for the learner to explicitly select one or more listed URLs. Run
   `npm run studio -- confirm-sources <folder> <objective-id> --source <url>`
   with one `--source` for each selected URL. Repeat the same selection to
   resume interrupted downloads without repeating completed ones.
4. Inspect the checkpointed sources for direct support of the objective.
   Report the evidence paths and any gaps, then stop. The discovery
   checkpoint is separate from the active `prepare` checkpoint and is not
   an approval to author or publish.

## Prepare or refresh the active package

Inputs: exam identifier, package folder, optional supported public source URLs
or technical Learn search query. The output is a retrieval checkpoint in the
package's `.exam-studio` directory.

1. Use `npm run studio -- prepare <exam-id> <folder>` and add `--source` for each
   selected URL or `--query` for a topic-specific public Learn search. For
   supplementary evidence, propose specific Azure ML Examples Markdown files
   (`main` or full commit SHA) or English GitHub Actions Docs articles, explain
   their relevance, and wait for explicit selection before using `--source`.
   Never put confidential or personal information into a search or URL.
2. Read `npm run studio -- evidence <folder>` for the official blueprint, source
   fingerprints, and evidence file paths. Confirm that at least one technical
   source directly supports the selected objective. Do not invent dates, weights,
   or objectives, or continue with an unverified credential.
3. On retry, repeat the original arguments to resume. Use `--refresh` when the
   user requests current evidence or when selection changes. Include all
   explicit sources the package still needs. A refresh requires a new review;
   it does not replace a published course.
