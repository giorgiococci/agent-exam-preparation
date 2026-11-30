---
title: Agentic Exam Preparation Studio
description: Run the local certification learning player or generate a new source-reviewed study slice.
---

Exam Studio turns an official exam blueprint into a local learning package. The
AI-300 example covers three of 58 official objectives: online and batch inference
deployment, endpoint testing and troubleshooting, and safe rollout and rollback.
It contains three lessons, two simulated exercises, 16 independently reviewed
AI-generated questions, and an explicit coverage map.
It is not a full AI-300 course or an estimate of readiness for the official exam.

## Open the example

Use Node.js 22.18 or later and npm. The player opens the `AI-300` entry in
[exam-packages.json](./exam-packages.json) by default. It points to the sibling
`ai-300-learning-package` directory. You can override the player path with
`EXAM_STUDIO_PACKAGE`.

```powershell
npm ci
npm run dev
```

Open the localhost URL printed by Vite. In Study guide, browse the official
domains and objectives, search lesson and exercise content, or filter by
coverage. Coverage shows what the course teaches. Completion shows which
lessons you have marked as complete. Open a lesson from the index, bookmark its
link, or move to the previous or next published lesson in blueprint order. Use
Published lessons in the side menu to jump between lessons without returning to
the index. On small screens, expand Published lessons to show the links.

Check answers in Practice and take a configurable timed attempt in Mock exam.
Use Results to review answer explanations or to export and import local progress.
Import replaces the progress for the current exam.

When a lesson includes a Guided exercise, use the supplied simulated data to
reason through the case before opening the worked solution. JSON and logs are
formatted as separate blocks. Guided exercises do not require Azure or commands
and are separate from scored practice.

For a static build run `npm run build`, then `npm run preview`. Serve `dist` from
a local HTTP server; opening the HTML by double-clicking is not supported.
Reading and practising require no model, Azure subscription, or external network
once dependencies and the course are available. Opening source links still needs
internet access. A lesson figure loads automatically from Microsoft Learn when
you scroll near it. The caption remains available offline.
Lessons can also use short emphasis, bullet lists, and comparison tables.
Search includes the text in those blocks.

When a lesson includes a case study, answer all questions using the shared
simulation materials. Submit once to see the score and explanations. The case
attempt is not saved, and its questions are not shown separately in Practice or
Mock exam without their shared context.

When a course includes flashcards, open them from **Flashcards** or from the
lesson. Try to answer before revealing the back and its sources. **Review again**
brings the card back in ten minutes. **I remembered** schedules the next review
after 1, 3, 7, 14, or 30 days as you recall it successfully. Flashcards do not
count toward practice or exam scores. Their schedule is saved locally and
included in progress export and import.

Progress is specific to the browser profile and URL origin,
including the port. Keep the same origin or transfer progress by JSON export.

## Discover sources without changing the course

For an already prepared package, use `evidence` to find an official objective
ID and `discover` to propose Microsoft Learn sources for an uncovered objective.
Review the titles, URLs, and ranking reasons before selecting one or more.

```powershell
$package = '..\ai-300-learning-package'
$objective = 'implement-machine-learning-model-lifecycle-and-operations-moni-153d037e59'
npm run studio -- discover $package $objective
```

An optional `--query "<public technical query>"` can refine an unconfirmed
proposal. After selecting the sources, checkpoint exactly those URLs:

```powershell
npm run studio -- confirm-sources $package $objective --source '<selected URL>'
```

Repeat `--source` for each URL and rerun the same selection to resume an
interrupted fetch. Proposals and selections are saved under
`.exam-studio/discovery`. They do not update the active evidence checkpoint,
draft, review, or published course.

When coordinating research, Exam Studio checks the relevant sections before
asking you to select sources. For each objective, it shows which teaching
points the verified sections support and what is still missing. One page is
enough only if it covers the core points; otherwise it combines complementary
sources and follows targeted references. It does not add new sources to the
package without approval.

## Generate or refresh a slice

In VS Code, choose the **Copilot** harness and the **Exam Studio** agent. For example:

> Create an AI-300 lesson on provisioning Azure resources with GitHub Actions.

The coordinator matches the topic to the official objective and looks up the
package in [exam-packages.json](./exam-packages.json). Paths are relative to the
registry file unless absolute. The coordinator uses an explicitly supplied
folder instead, or asks you for a folder if the configured path is unavailable.
It does not scan for packages. Check the exact path with
`npm run studio -- package-path AI-300`.

For a whole domain, the coordinator identifies what is already covered and
groups the remaining objectives by blueprint topic. It asks you to select
any new sources for objectives with sufficient evidence, then
delegates lesson authoring and independent review to separate agents. Any guided
exercise is a simulation. The coordinator shows the reviewed draft and waits
for your approval before publishing.
Content follows the existing package language unless you request another one.

The CLI commands are also available directly:

```powershell
$learn = 'https://learn.microsoft.com/en-us/azure/machine-learning'
npm run studio -- prepare AI-300 ..\ai-300-learning-package `
  --source "$learn/how-to-safely-rollout-online-endpoints?view=azureml-api-2" `
  --source "$learn/concept-endpoints-online?view=azureml-api-2" `
  --source "$learn/reference-yaml-endpoint-online?view=azureml-api-2" `
  --source "$learn/how-to-troubleshoot-online-endpoints?view=azureml-api-2" `
  --source "$learn/how-to-deploy-online-endpoints?view=azureml-api-2" `
  --source "$learn/how-to-monitor-online-endpoints?view=azureml-api-2" `
  --source "$learn/concept-endpoints-batch?view=azureml-api-2" `
  --source "$learn/how-to-use-batch-model-deployments?view=azureml-api-2"
npm run studio -- evidence ..\ai-300-learning-package
npm run studio -- review-input ..\ai-300-learning-package
npm run studio -- publish ..\ai-300-learning-package
```

`prepare` does not generate lessons or questions. After retrieval, the author
produces `draft.json`, and the independent reviewer uses the `review-input`
digest to produce `review.json`. Repeat the same prepare arguments to resume.
Use `--refresh` to retrieve fresh evidence or to change the source selection,
then get fresh approval. Revisions never silently replace past releases.
Run only one prepare or publish process per package folder at a time.

### Use official supplementary sources

Microsoft Learn defines the exam objectives and is the reference for Azure
product behavior. When an objective needs an official example or tool
reference, pass it explicitly with `--source`. The first supported sources
outside Learn are [Azure ML Examples](https://github.com/Azure/azureml-examples/blob/main/sdk/python/README.md)
Markdown files on `main` or at a full commit SHA, and English
[GitHub Actions documentation articles](https://docs.github.com/en/actions/get-started/understand-github-actions).
For example:

```powershell
npm run studio -- prepare AI-300 .\ai-300-new-slice `
  --source 'https://github.com/Azure/azureml-examples/blob/main/sdk/python/README.md' `
  --source 'https://docs.github.com/en/actions/get-started/understand-github-actions'
```

For an existing package, use `--refresh` with the full selection, including the
sources you still want to cite. Supplementary sources are not auto-selected by
search. Each gets its own publisher, canonical link, local evidence file with
attribution, and fingerprint. The usual independent review is required before
lessons or questions using the sources can be published. Source text stays in
the local checkpoint, not in the published course.

### Open another published package

```powershell
$env:EXAM_STUDIO_PACKAGE = 'C:\path\to\another-package'
npm run dev
```

## MCP and tests

The [VS Code configuration](./.vscode/mcp.json) declares the public Microsoft Learn
Streamable HTTP endpoint. The CLI uses the same service through the TypeScript MCP
SDK and verifies credential scheduling against the public Learn page. It does not
need credentials. Pass only supported public URLs and public queries, never
secrets or private document contents. Firecrawl is not installed or required.

```powershell
npm test
npx playwright install chromium
npm run test:browser
npm run build
```

The browser tests use the published AI-300 example; unset `EXAM_STUDIO_PACKAGE`
before running them if it points to another course.

The [architecture](./docs/architecture.md) covers component reuse, data contracts,
the publication gate, and the remaining MVP work. The current slice supports one
English Microsoft outline per exam and single-choice questions. It does not yet
provide full coverage, weighted full mock exams, external document
ingestion, or a generation UI. Client-side answer hiding is a study feature, not
an exam security boundary.
