import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { resolvePackage } from "../package-location.ts";
import { confirmSources, discoverSources, evidence, prepare, publish, reviewInput } from "./workspace.ts";
import { usingLearn } from "./learn.ts";

const usage = `npm run studio -- package-path <exam-id>
npm run studio -- prepare <exam-id> <package-folder> [--query "public query"] [--source <official source URL>] [--refresh]
npm run studio -- discover <package-folder> <uncovered-objective-id> [--query "public query"]
npm run studio -- confirm-sources <package-folder> <uncovered-objective-id> --source <proposed URL> [--source <proposed URL>]
npm run studio -- evidence <package-folder>
npm run studio -- review-input <package-folder>
npm run studio -- publish <package-folder>`;

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === undefined) {
    console.log(usage);
    return;
  }
  if (command === "discover" || command === "confirm-sources") {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { source: { type: "string", multiple: true }, query: { type: "string" } },
    });
    if (positionals.length !== 2 || (command === "discover" ? values.source : values.query !== undefined)) throw new Error(usage);
    const [folder, objective] = positionals;
    const result = command === "discover"
      ? await discoverSources(resolve(folder), objective, usingLearn, values.query)
      : await confirmSources(resolve(folder), objective, values.source ?? [], usingLearn);
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  if (command === "prepare") {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: {
        query: { type: "string" }, source: { type: "string", multiple: true }, refresh: { type: "boolean" },
      },
    });
    if (positionals.length !== 2) throw new Error(usage);
    const [code, folder] = positionals;
    const state = await prepare(resolve(folder), {
      code: code.toUpperCase(), query: values.query, urls: values.source ?? [],
    }, values.refresh ?? false, usingLearn);
    const objectiveCount = state.blueprint.domains.reduce((sum, domain) => sum + domain.objectives.length, 0);
    console.log(`${state.blueprint.examId}: ${state.blueprint.status}, ${state.blueprint.domains.length} domains, ${objectiveCount} objectives, ${state.documents.length} sources.`);
    if (state.blueprint.status !== "schedulable") process.exitCode = 1;
    return;
  }
  if (args.length !== 1) throw new Error(usage);
  if (command === "package-path") {
    console.log(JSON.stringify(await resolvePackage(args[0]), null, 2));
    return;
  }
  const folder = resolve(args[0]);
  if (command === "evidence") console.log(JSON.stringify(await evidence(folder), null, 2));
  else if (command === "review-input") console.log(JSON.stringify(await reviewInput(folder), null, 2));
  else if (command === "publish") {
    const course = await publish(folder);
    console.log(`Published ${course.examId} ${course.revision}; ${course.modules.length} modules, ${course.questions.length} questions, ${course.coverage.filter(({ status }) => status === "gap").length} coverage gaps.`);
  } else throw new Error(usage);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
