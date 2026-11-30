import { useState } from "react";
import course from "virtual:exam-course";
import type { Course, LessonBlock } from "../contracts.ts";

type Module = Course["modules"][number];
type Examples = Module["sections"][number]["examples"];
export type CoverageFilter = "all" | Course["coverage"][number]["status"];

export const studyHref = "#study";
export const lessonHref = (id: string) => `${studyHref}/${id}`;

const coverage = new Map(course.coverage.map(({ objectiveId, status }) => [objectiveId, status]));
export const covered = course.coverage.filter(({ status }) => status === "covered").length;

const exampleTerms = (items: Examples) => items?.flatMap(({ label, content }) =>
  [label, typeof content === "string" ? content : JSON.stringify(content)]) ?? [];

const blockTerms = (block: LessonBlock) => {
  switch (block.type) {
    case "paragraph": return [block.text];
    case "list": return block.items;
    case "table": return [block.caption, ...block.columns, ...block.rows.flat()];
  }
};

function indexLesson(module: Module) {
  const { exercise, caseStudy } = module;
  const sections = module.sections.map(({ title, paragraphs, blocks, examples, figure, sectionLinks }) => ({
    title,
    text: [title, ...paragraphs, ...(blocks?.flatMap(blockTerms) ?? []), ...exampleTerms(examples), figure?.alt, figure?.caption,
      ...(sectionLinks?.map(({ label }) => label) ?? [])].join(" ").toLowerCase(),
  }));
  if (exercise) sections.push({
    title: exercise.title,
    text: [exercise.title, exercise.scenario, ...exercise.tasks, ...exercise.solution,
      ...exampleTerms(exercise.examples)].join(" ").toLowerCase(),
  });
  if (caseStudy) sections.push({
    title: caseStudy.title,
    text: [caseStudy.title, caseStudy.scenario, ...exampleTerms(caseStudy.examples)].join(" ").toLowerCase(),
  });
  return { module, sections, text: [module.title, module.summary, ...sections.map(({ text }) => text)].join(" ").toLowerCase() };
}

const modulesByObjective = new Map<string, ReturnType<typeof indexLesson>[]>();
for (const module of course.modules) {
  const entries = modulesByObjective.get(module.objectiveId) ?? [];
  entries.push(indexLesson(module));
  modulesByObjective.set(module.objectiveId, entries);
}

const domains = course.blueprint.domains.map(({ id, title, weight, objectives }) => {
  const groups = new Map<string, {
    id: string; title: string; covered: boolean; lessons: ReturnType<typeof indexLesson>[];
  }[]>();
  for (const objective of objectives) {
    const entries = groups.get(objective.group) ?? [];
    entries.push({
      id: objective.id, title: objective.title, covered: coverage.get(objective.id) === "covered",
      lessons: modulesByObjective.get(objective.id) ?? [],
    });
    groups.set(objective.group, entries);
  }
  return {
    id, title, weight, groups: [...groups], total: objectives.length,
    covered: objectives.filter((objective) => coverage.get(objective.id) === "covered").length,
  };
});

export const orderedLessons = domains.flatMap((domain) => domain.groups.flatMap(([group, objectives]) =>
  objectives.flatMap((objective) => objective.lessons.map(({ module }) =>
    ({ module, domain: domain.title, group, objective: objective.title })))));

export function LessonNavigation({ currentId }: { currentId?: string }) {
  const [expanded, setExpanded] = useState(false);

  return <nav className="rail-lessons" aria-label="Published lessons">
    <p className="eyebrow">Published lessons</p>
    <button className="rail-lessons-toggle" aria-expanded={expanded} aria-controls="rail-lesson-list"
      onClick={() => setExpanded(!expanded)}>Published lessons</button>
    <ol id="rail-lesson-list" className={expanded ? "expanded" : undefined}>
      {orderedLessons.map(({ module }) => <li key={module.id}>
        <a href={lessonHref(module.id)} aria-current={module.id === currentId ? "page" : undefined}
          onClick={(event) => {
            if (module.id !== currentId && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) setExpanded(false);
          }}>{module.title}</a>
      </li>)}
    </ol>
  </nav>;
}

export function StudyIndex({ search, filter, completed, onSearch, onFilter }: {
  search: string; filter: CoverageFilter; completed: string[];
  onSearch: (value: string) => void; onFilter: (value: CoverageFilter) => void;
}) {
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const isFiltering = terms.length > 0 || filter !== "all";
  const filterKey = `${filter}:${terms.join(" ")}`;
  const matches = (text: string) => terms.every((term) => text.includes(term));
  const visible = domains.flatMap((domain) => {
    const groups = domain.groups.flatMap(([group, objectives]) => {
      const entries = objectives.flatMap((objective) => {
        if (filter !== "all" && objective.covered !== (filter === "covered")) return [];
        const context = `${domain.title} ${group} ${objective.title}`.toLowerCase();
        const lessons = objective.lessons.filter(({ text }) => matches(`${context} ${text}`));
        return matches(context) || lessons.length ? [{ ...objective, lessons }] : [];
      });
      return entries.length ? [{ group, entries }] : [];
    });
    return groups.length ? [{ ...domain, groups }] : [];
  });
  const total = course.coverage.length;
  const matchesCount = visible.reduce((count, domain) =>
    count + domain.groups.reduce((sum, { entries }) => sum + entries.length, 0), 0);

  return <>
    <p className="intro">Browse the official exam objectives. Coverage describes what this course teaches; completion tracks what you have studied.</p>
    <section className="panel guide-controls" aria-label="Find an objective or lesson">
      <p className="guide-coverage"><strong>{covered} / {total} objectives covered</strong> · {total - covered} not covered</p>
      <div className="controls">
        <label className="search">Search objectives and lessons<input type="search" value={search}
          placeholder="e.g. mirroring, timeout, MLflow" onChange={(event) => onSearch(event.target.value)} /></label>
        <label>Coverage<select value={filter} onChange={(event) => {
          const value = event.currentTarget.value;
          if (value === "all" || value === "covered" || value === "gap") onFilter(value);
        }}>
          <option value="all">All objectives</option>
          <option value="covered">Covered</option>
          <option value="gap">Not covered</option>
        </select></label>
      </div>
      <p className="guide-count" role="status">{isFiltering
        ? matchesCount ? `${matchesCount} of ${total} objectives match` : "No objectives or lessons match your search and filters."
        : ""}</p>
    </section>
    <div className="stack guide-domains">
      {visible.map((domain) => <details className="panel guide-domain" key={`${domain.id}:${filterKey}`}
        open={isFiltering || domain.covered > 0}>
        <summary><h2>{domain.title} <span className="pill">{domain.covered} / {domain.total} covered</span>
          <span className="guide-weight">{domain.weight ? `Exam weight: ${domain.weight.min}–${domain.weight.max}%` : "Exam weight unavailable"}</span>
        </h2></summary>
        {domain.groups.map(({ group, entries }) => <details className="guide-group" key={group}
          open={isFiltering || entries.some((entry) => entry.covered)}>
          <summary><h3>{group}</h3></summary>
          <ul className="guide-objectives">{entries.map((entry) => <li className="guide-objective" key={entry.id}>
            <div className="status-row"><h4>{entry.title}</h4>
              <span className={`pill ${entry.covered ? "covered" : "gap"}`}>{entry.covered ? "Covered" : "Not covered"}</span>
            </div>
            {entry.lessons.map(({ module, sections }) => {
              const matchedSections = terms.length ? sections.filter(({ text }) => matches(text)) : [];
              return <div className="guide-lesson" key={module.id}>
                <a href={lessonHref(module.id)}>{module.title}</a>
                <span className="guide-progress">{completed.includes(module.id) ? "Completed" : "Not completed"}</span>
                {matchedSections.length > 0 && <p className="guide-matches">
                  Found in: {matchedSections.map(({ title }) => title).join("; ")}
                </p>}
              </div>;
            })}
          </li>)}</ul>
        </details>)}
      </details>)}
    </div>
  </>;
}
