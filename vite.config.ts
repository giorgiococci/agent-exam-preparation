import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import { courseSchema } from "./src/contracts.ts";
import { resolvePackage } from "./src/package-location.ts";

const virtual = "virtual:exam-course";
const internal = `\0${virtual}`;

export default defineConfig({
  base: "./",
  plugins: [{
    name: "exam-course",
    resolveId: (id) => id === virtual ? internal : undefined,
    async load(id) {
      if (id !== internal) return;
      const file = resolve(process.env.EXAM_STUDIO_PACKAGE ?? (await resolvePackage("AI-300")).packageFolder, "course.json");
      this.addWatchFile(file);
      try {
        const course = courseSchema.parse(JSON.parse(await readFile(file, "utf8")));
        return `export default ${JSON.stringify(course)}`;
      } catch (error) {
        throw new Error(`Cannot load published course ${file}. Publish a course or set EXAM_STUDIO_PACKAGE.`, { cause: error });
      }
    },
  }],
});
