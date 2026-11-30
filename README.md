---
title: Agentic Exam Preparation Studio
description: Run the local certification learning player or generate a new source-reviewed study slice.
---

Exam Studio turns an official exam blueprint into a local learning package. The
AI-300 example covers two of 58 official objectives: safe rollout and rollback,
and testing and troubleshooting for Azure Machine Learning online endpoints.
It contains two lessons, a simulated troubleshooting exercise, 11 independently
reviewed AI-generated questions, and an explicit coverage map.
It is not a full AI-300 course or an estimate of readiness for the official exam.

## Open the example

Use Node.js 22.18 or later and npm. Put the `ai-300-learning-package` repository
next to this project, or set `EXAM_STUDIO_PACKAGE` to the directory containing its
published `course.json`.

```powershell
npm ci
npm run dev
```

Open the localhost URL printed by Vite. Study the lesson, check answers in
Practice, and take a configurable timed attempt in Mock exam. Use Results to
review answer explanations or to export and import local progress. Import
replaces the progress for the current exam.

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
Progress is specific to the browser profile and URL origin,
including the port. Keep the same origin or transfer progress by JSON export.

## Generate or refresh a slice

In VS Code, choose the **Copilot** harness and the **Exam Studio** agent. For example:

> Create a study slice for AI-300 covering safe rollout and rollback of managed
> online deployments. Use the existing sibling package.

The coordinator calls the CLI and delegates authoring and review to separate agents.
The CLI commands are also available directly:

```powershell
$learn = 'https://learn.microsoft.com/en-us/azure/machine-learning'
npm run studio -- prepare AI-300 ..\ai-300-learning-package `
  --source "$learn/how-to-safely-rollout-online-endpoints?view=azureml-api-2" `
  --source "$learn/concept-endpoints-online?view=azureml-api-2" `
  --source "$learn/reference-yaml-endpoint-online?view=azureml-api-2" `
  --source "$learn/how-to-troubleshoot-online-endpoints?view=azureml-api-2" `
  --source "$learn/how-to-deploy-online-endpoints?view=azureml-api-2" `
  --source "$learn/how-to-monitor-online-endpoints?view=azureml-api-2"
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

To open a different published package:

```powershell
$env:EXAM_STUDIO_PACKAGE = 'C:\path\to\another-package'
npm run dev
```

## MCP and tests

The [VS Code configuration](./.vscode/mcp.json) declares the public Microsoft Learn
Streamable HTTP endpoint. The CLI uses the same service through the TypeScript MCP
SDK and verifies credential scheduling against the public Learn page. It does not
need credentials. Pass only public Learn URLs and queries, never secrets or private
document contents. Firecrawl is not installed or required.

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
provide full coverage, flashcards, weighted full mock exams, external document
ingestion, or a generation UI. Client-side answer hiding is a study feature, not
an exam security boundary.
