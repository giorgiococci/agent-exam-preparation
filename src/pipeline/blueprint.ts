import { createHash } from "node:crypto";
import { blueprintSchema } from "../contracts.ts";
import type { Blueprint, Source } from "../contracts.ts";

export const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const slug = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const stableId = (value: string) => `${slug(value).slice(0, 62).replace(/-$/, "")}-${hash(value.toLowerCase()).slice(0, 10)}`;
const clean = (line: string) => line.replace(/[*_`]/g, "").trim();

export function extractBlueprint(
  code: string, guide: Source, markdown: string, credential: Source, credentialMarkdown: string,
): Blueprint {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r?\n/);
  const heading = lines.find((line) => /^# /.test(line))?.slice(2);
  const title = heading?.match(new RegExp(`^Study guide for Exam ${code}:\\s*(.+?)(?: \\| Microsoft Learn)?$`, "i"))?.[1];
  if (!title) throw new Error(`The official study guide did not identify exam ${code}.`);
  const outlines = lines.flatMap((line, index) => /^## Skills measured(?:\s+as of\s+.+)?\s*$/i.test(line) ? [index] : []);
  if (outlines.length !== 1) throw new Error(`Expected one official skills outline for ${code}; got ${outlines.length}.`);
  const start = outlines[0];
  const rest = lines.slice(start + 1);
  const nextSection = rest.findIndex((line) => /^## /.test(line));
  const block = rest.slice(0, nextSection < 0 ? undefined : nextSection);
  const atGlance = block.findIndex((line) => /^### Skills at a glance\s*$/i.test(line));
  if (atGlance < 0) throw new Error(`The ${code} outline has no skills-at-a-glance section.`);
  const range = /^(.*?)\s+\((\d{1,3})\s*[-–—]\s*(\d{1,3})%\)\s*$/;
  const unpack = (value: string) => {
    const match = clean(value).match(range);
    return match
      ? { title: match[1], weight: { min: Number(match[2]), max: Number(match[3]) } }
      : { title: clean(value), weight: null };
  };
  const afterGlance = block.slice(atGlance + 1);
  const firstHeading = afterGlance.findIndex((line) => /^### /.test(line));
  if (firstHeading < 0) throw new Error(`No domain sections found in the ${code} outline.`);
  const bullet = /^\s*[-*+]\s+(.+)\s*$/;
  const rows = afterGlance.slice(0, firstHeading).flatMap((line) => {
    const match = line.match(bullet);
    return match ? [unpack(match[1])] : [];
  });
  const domains: Blueprint["domains"] = [];
  let current: Blueprint["domains"][number] | undefined;
  let group: string | undefined;
  for (const line of afterGlance.slice(firstHeading)) {
    if (/^### /.test(line)) {
      const { title: domainTitle, weight } = unpack(line.slice(4));
      const row = rows[domains.length];
      if (!row || row.title.toLowerCase() !== domainTitle.toLowerCase()
        || (row.weight && weight && JSON.stringify(row.weight) !== JSON.stringify(weight))) {
        throw new Error(`Domain heading does not match the official overview: ${domainTitle}.`);
      }
      current = { id: stableId(domainTitle), title: domainTitle, weight: weight ?? row.weight, objectives: [] };
      domains.push(current);
      group = undefined;
    } else if (current && /^#### /.test(line)) {
      group = clean(line.slice(5));
    } else {
      const match = line.match(bullet);
      if (current && match) {
        const objectiveTitle = clean(match[1]);
        current.objectives.push({
          id: stableId(`${current.title}/${group ?? current.title}/${objectiveTitle}`),
          group: group ?? current.title,
          title: objectiveTitle,
        });
      }
    }
  }
  if (domains.length !== rows.length || new Set(domains.map(({ id }) => id)).size !== domains.length
    || domains.some(({ objectives }) => new Set(objectives.map(({ id }) => id)).size !== objectives.length)) {
    throw new Error(`Incomplete or duplicate official domains/objectives in ${code}.`);
  }
  const status = /\b(?:this exam (?:has been|is) retired|exam retired on)\b/i.test(credentialMarkdown)
    ? "retired"
    : new RegExp(`[?&](?:amp;)?examUid=exam\\.${code}\\b`, "i").test(credentialMarkdown)
      ? "schedulable" : "unverified";
  const facts = {
    examId: code, title, language: "en-us", guideUrl: guide.url, credentialUrl: credential.url, status,
    effective: lines[start].match(/as of (.+?)\s*$/i)?.[1] ?? null, domains,
  };
  return blueprintSchema.parse({ ...facts, retrievedAt: guide.retrievedAt, revision: hash(JSON.stringify(facts)) });
}
