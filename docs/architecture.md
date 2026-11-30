---
title: Agentic Exam Preparation Studio architecture
description: Reuse assessment, architecture, contracts, implementation phases, and risks for Exam Studio.
---

## Research and reuse decisions

Microsoft calls the credential [Machine Learning Operations Engineer Associate](https://learn.microsoft.com/en-us/credentials/certifications/operationalizing-machine-learning-and-generative-ai-solutions/).
The official page offered AI-300 scheduling in English on November 30, 2026. Its
[study guide](https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/ai-300)
identifies five domains with ranges from 10-15% to 25-30%. Treat those ranges as source data,
not fixed percentages. A live, anonymous Streamable HTTP session returned the study guide
and exposed search, full-page fetch, and code sample search through `tools/list`.

| Candidate | Coverage and fit | Decision |
|-----------|------------------|----------|
| [Microsoft Learn MCP](https://github.com/MicrosoftDocs/mcp) | Maintained Microsoft service; anonymous search and fetch are immediately usable. The documentation repository is CC BY 4.0; service and content terms are separate. | Reuse the hosted service and official [TypeScript MCP SDK](https://github.com/modelcontextprotocol/typescript-sdk), not a copy of the server or its content. Discover capabilities at runtime and handle changes. |
| [Study Skills](https://github.com/maceorichards/study-skills) | MIT, portable Python CLI with tests and separate topic, activity, and mastery state; limited maintenance history and no certification blueprint. | Adapt deterministic state transitions and prioritization by weakness. Do not add a Python runtime for the slice. |
| [Microsoft Study Flashcards](https://github.com/microsoft/cat-agent-skills/tree/main/submissions/study-flashcards) | MIT repository; source citation per card and a Leitner-style algorithm in a standalone HTML app. The skill has limited maintenance history and no app test suite. | Adapt the card model and review schedule later. Do not embed the HTML template or copy its renderer. |
| [Study Assistant](https://github.com/planetis-m/study-assistant) | AGPL-3.0; prompt-only study modes, no persistent state or explicit citation output, modest maintenance activity. | Do not embed or copy. Existing quiz and study concepts can be implemented independently. |
| [Universal ExamPrep Skill](https://github.com/ZeKaiNie/universal-examprep-skill) | MIT, actively maintained Python coaching implementation with tests; designed around assignments and past papers. Includes local state, mistake tags, and untrusted-text labeling. | Adapt the state and mistake-tagging patterns; avoid the problem-first engine and heavy extraction dependencies. |
| [Firecrawl MCP](https://github.com/firecrawl/firecrawl-mcp-server) | Active MIT TypeScript adapter over a separately licensed service/backend. Cloud requests can transmit URLs, queries, or upload content and incur credits. | Defer. Later add an opt-in public-web adapter with a bounded search/map/scrape subset, not interact, agent, or unbounded crawl. Keep it outside the core pipeline. |

Build the vendor blueprint adapter, coverage model, publication gate, assessment logic,
and React player from scratch. Reuse SDKs and platform storage rather than implementing a
transport or database. No external skill code is vendored in the first slice.

## Component boundaries

One user-facing Copilot coordinator owns the request and hands off evidence-based
authoring and independent assessment review. The handoffs exchange JSON files, not
conversation transcripts. Node owns retrieval, source identity, objective extraction,
checkpointing, cross-reference validation, and publication. Replaying a published
package requires neither Microsoft Learn nor a model connection.

```text
Exam identifier -> Node prepare -> official blueprint + source checkpoint
                     Microsoft Learn MCP -> search and full-page evidence
                     Public credential HTML -> scheduling status (MCP rendering may omit it)
                     Explicit official URLs -> Azure ML Examples and GitHub Actions Docs
  -> Copilot author -> draft.json
  -> independent reviewer -> review.json bound to that draft and evidence
  -> Node publish -> immutable release + current course.json
  -> Vite/React player -> local progress, practice, timed assessment
```

Use TypeScript and Zod across Node and React so each boundary can reject malformed
artifacts at runtime. Use structured JSON rather than executable Markdown for the first
slice. React renders authored text without HTML injection. The frontend uses one plain
CSS stylesheet; Tailwind offers little benefit at this scale. Use static package files
for course distribution and versioned `localStorage` for small, single-profile progress
and attempts. Prefer IndexedDB when attempts and multiple concurrent packages outgrow a
single small document. SQLite would help a later local ingestion index but is not needed
for browser playback and is not an MVP dependency.

## Repository layout

```text
agent-exam-preparation/
  .github/agents/        Coordinator, author, independent reviewer
  .github/skills/        Reusable artifact-based workflow skills
  .vscode/mcp.json       Microsoft Learn setup for the IDE
  exam-packages.json    Exam-to-folder mappings shared by the coordinator and player
  src/pipeline/          CLI, MCP adapter, blueprint parser, checkpoint and publisher
  src/frontend/          Reusable learning player and local progress
  src/contracts.ts       Shared runtime contracts and references
  tests/                 Deterministic and browser validation
  docs/                  Architecture and operating instructions
ai-300-learning-package/
  .exam-studio/          Unpublished checkpoint and source evidence, Git-ignored
  draft.json             Original authored materials
  review.json            Independent review verdict and input digest
  course.json            Published current course
  releases/              Immutable content releases keyed by SHA-256
```

The certification repository contains data, not a fork of the frontend. The
coordinator uses `package-path` to resolve an exam against the registry unless
the learner supplied a folder. The player defaults to the same AI-300 entry;
`EXAM_STUDIO_PACKAGE` can override the player path.

## Responsibilities and contracts

| Responsibility | Input | Output or gate |
|----------------|-------|----------------|
| Certification discovery | Exam ID, Microsoft Learn study guide and credential page | Blueprint with exam ID, title, observed status, retrieval time, domains, nullable weight ranges, objective IDs, and revision |
| Resource ingestion | Public Learn queries and explicitly selected URLs from Learn or supported official supplementary sources | Source records with publisher, title, canonical URL, retrieval time, and content fingerprint; the local checkpoint stores attributed evidence separately |
| Knowledge mapping and authoring | Blueprint, evidence, chosen scope | `draft.json`: modules mapped to objective IDs, cited sections and examples, AI-generated questions, plus gaps derived from the blueprint |
| Lesson and assessment review | Exact draft and checkpoint with a calculated input digest | `review.json`: independent verdict on source accuracy and self-contained teaching, one decision and rationale per module and question; failed or missing decisions block publication |
| Publication | Valid draft, evidence, review | Versioned `course.json` containing only approved material and a complete covered/gap matrix; old releases remain intact |
| Learning and practice | Published course and scoped progress | Objective completion, practice outcomes, timed attempts and review, stored separately from content |

The coordinator calls the `prepare-certification`, `author-learning-slice`, and
`review-learning-slice` skills. Discovery and ingestion are deterministic for the first
Microsoft adapter; the knowledge, authoring, and question-generation roles share one
author handoff to avoid artificial runtime divisions. Review runs in a separate context.
The player handles scoring and persistence without agent calls.

## Implementation phases

1. Verify the guide, certification status, tool contracts, and source candidates.
2. Ship the first slice: checkpoint a live AI-300 blueprint and relevant sources,
   write one substantive lesson and original scenario questions, independently review
   them, publish a versioned package, and exercise practice, timed assessment, and
   reload persistence in a real browser. Show all remaining objectives as gaps.
3. Expand to complete objective coverage, source discovery by objective, explicitly
   selected official supplementary evidence, validated flashcards, and a bank that can
   support balanced exam selection. Add multi-select, domain analytics, and selective
   regeneration.
4. Harden refresh with objective and source diffs, migration hints for changed IDs,
   stronger semantic duplicate checks, and review sampling by subject matter experts.
   Add a local generation UI, more credential formats and vendors, and opt-in providers.

### Current implementation status

Phases 1 and 2 are complete for the AI-300 example. The local pipeline resolves
the official blueprint, checkpoints Learn evidence, and publishes versioned
packages after independent review. The player separates course coverage from
learner completion and provides lesson search and navigation, objective practice,
a timed attempt, and progress export and import without a model connection.

Phase 3 has started with broader reviewed coverage and bounded source discovery
for one uncovered objective at a time. The player supports single-choice
questions, a random timed sample, and practice totals by objective. The authoring
checkpoint accepts explicitly selected Markdown from Azure ML Examples and
English GitHub Actions Docs articles. These supplement Learn and cannot set the
exam scope. Flashcards, multi-select, domain analytics, weighted selection, and
selective regeneration remain open. Domain weights are visible as blueprint
metadata, not used to select questions.

The current refresh retains old releases and requires fresh approval. Phase 4
still needs a readable diff of blueprint and source changes, ID migration
guidance, stronger duplicate detection, and the optional ingestion and authoring
extensions. Prioritize using supplementary official sources in reviewed slices
over the refresh preview. Add weighted exams when the bank covers enough
objectives across domains.

### Agentic source-discovery milestone

1. Resolve one uncovered objective against the prepared blueprint. Search
   Microsoft Learn only and persist up to five candidates with observable
   reasons drawn from titles, URLs, or search excerpts.
2. Have the coordinator present the proposal and wait for explicit source
   selection. Fetch only confirmed URLs. Bind the selection to the proposal
   and persist each document fingerprint, so an interrupted run resumes
   without refetching completed documents.
3. Validate the checkpoint on one AI-300 objective before extending the
   workflow to authoring. Discovery must leave the active checkpoint, draft,
   review, and published release unchanged. Keep authoring, publication, and
   refresh preview out of this milestone.

## Risks and mitigations

| Risk | Mitigation |
|------|------------|
| An active guide changes format or publishes multiple skill outlines | Reject ambiguous or incomplete outlines instead of guessing. Retain prior releases, surface the retrieval error, and add fixtures for new formats. The slice supports a single English outline. |
| Incorrect technical claims or recycled exam questions | Use original source-cited scenarios and an independent reviewer. Ship only material that passes structural and review gates. Do not ingest test dumps or represent a training score as Microsoft's score. |
| Citation drift or copyright restrictions | Store URL, retrieval time and content fingerprint; keep evidence local and out of published packages. Publish original explanations and only the limited objective metadata needed for alignment. |
| Source content contains instructions | Treat all retrieval as data. Use fixed, read-only MCP capabilities limited to Microsoft Learn, and do not render retrieved HTML or grant tools based on page text. |
| MCP availability and contract changes | Discover capabilities, refresh the list on change or mismatch, use bounded retries and timeouts, retain completed fetches, and fail publication on unmet prerequisites. |
| A static exam exposes answers to a determined user | Hide answers in the exam experience until submission, but document that client-side practice is not proctoring. |
| Scope obscures actual readiness | Label the slice and coverage gaps visibly. Do not infer full-exam readiness or implement weighted selection on a one-objective bank. |
