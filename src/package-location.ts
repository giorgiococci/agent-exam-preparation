import { readFile, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { examId } from "./contracts.ts";

const registrySchema = z.record(examId, z.string().trim().min(1));
const registryPath = fileURLToPath(new URL("../exam-packages.json", import.meta.url));

export async function resolvePackage(code: string, registryFile = registryPath) {
  const exam = examId.parse(code.trim().toUpperCase());
  const registry = registrySchema.parse(JSON.parse(await readFile(registryFile, "utf8")));
  const folder = registry[exam];
  if (!folder) throw new Error(`No package folder configured for ${exam} in ${registryFile}.`);

  const packageFolder = resolve(dirname(registryFile), folder.replaceAll("\\", sep));
  if (!(await stat(packageFolder)).isDirectory()) {
    throw new Error(`Configured package path for ${exam} is not a directory: ${packageFolder}`);
  }
  return { examId: exam, packageFolder };
}
