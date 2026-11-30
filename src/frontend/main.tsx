import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import course from "virtual:exam-course";
import type { Question } from "../contracts.ts";
import { finishExam, initialProgress, readProgress, startExam } from "./study.ts";
import type { Attempt, ExamResult, Progress } from "./study.ts";
import "./style.css";

const pages = ["Overview", "Study guide", "Practice", "Mock exam", "Results"] as const;
type Page = typeof pages[number];
const storageKey = `exam-studio:1:${course.examId}`;
const bank = new Map(course.questions.map((question) => [question.id, question]));
const sources = new Map(course.sources.map((source) => [source.id, source]));
const objectives = new Map(course.blueprint.domains.flatMap((domain) => domain.objectives.map((item) => [item.id, item] as const)));
const covered = course.coverage.filter((item) => item.status === "covered").length;
const objectiveTitle = (id: string) => objectives.get(id)?.title ?? id;

function load() {
  try {
    const saved = localStorage.getItem(storageKey);
    return { progress: saved ? readProgress(saved, course) : initialProgress(course.examId), error: "" };
  } catch {
    return { progress: initialProgress(course.examId), error: "Saved progress could not be read. Import valid progress or continue without saving." };
  }
}

type Section = typeof course.modules[number]["sections"][number];
type SectionLinks = Section["sectionLinks"];
type Example = NonNullable<Section["examples"]>[number];

function exampleText(item: Example): string {
  return item.format === "json" ? JSON.stringify(item.content, null, 2) : item.content;
}

function exampleSearchTerms(items: Section["examples"]): string[] {
  return items?.flatMap((item) => [item.label, exampleText(item)]) ?? [];
}

function Examples({ items }: { items: Section["examples"] }) {
  return items?.map((item) => <figure className="example" key={item.label}>
    <figcaption>{item.label}</figcaption>
    <pre tabIndex={0} aria-label={item.label}><code>{exampleText(item)}</code></pre>
  </figure>);
}

function Citations({ ids, links }: { ids: string[]; links?: SectionLinks }) {
  const targets = ids.flatMap((id) => {
    const source = sources.get(id);
    if (!source) return [];
    const sections = links?.filter((link) => link.sourceId === id);
    return sections?.length ? sections.map(({ anchor, label }) => ({ href: `${source.url}#${anchor}`, label }))
      : [{ href: source.url, label: source.title }];
  });
  return <ul className="citations">{targets.map(({ href, label }) =>
    <li key={href}><a href={href} target="_blank" rel="noreferrer">{label} <span aria-hidden="true">↗</span></a></li>)}</ul>;
}

function SourceFigure({ figure, links }: { figure: NonNullable<Section["figure"]>; links?: SectionLinks }) {
  const [unavailable, setUnavailable] = useState(false);
  const source = sources.get(figure.sourceId);
  if (!source) return null;
  const anchor = links?.find((link) => link.sourceId === source.id)?.anchor;
  const url = new URL(figure.path, source.url);
  url.search = new URL(source.url).search;
  return <figure className="source-figure">
    {unavailable
      ? <p role="status">Diagram unavailable. The description is below.</p>
      : <img src={url.href} alt={figure.alt} loading="lazy" decoding="async" referrerPolicy="no-referrer"
          onError={() => setUnavailable(true)} />}
    <figcaption>{figure.caption} <a href={anchor ? `${source.url}#${anchor}` : source.url}
      target="_blank" rel="noreferrer">Diagram source: Microsoft Learn</a></figcaption>
  </figure>;
}

function Options({ question, value, disabled, onSelect }: {
  question: Question; value?: string; disabled?: boolean; onSelect: (id: string) => void;
}) {
  return <fieldset className="options">
    <legend>{question.prompt}</legend>
    <Examples items={question.examples} />
    {question.options.map((option, index) => <label key={option.id} className={value === option.id ? "chosen" : ""}>
      <input type="radio" name={question.id} value={option.id} checked={value === option.id} disabled={disabled}
        onChange={() => onSelect(option.id)} />
      <span className="letter" aria-hidden="true">{String.fromCharCode(65 + index)}</span>{option.text}
    </label>)}
  </fieldset>;
}

function Explanation({ question, answer }: { question: Question; answer?: string }) {
  const correct = answer === question.correctOptionId;
  return <section className={`feedback ${correct ? "good" : ""}`}>
    <h3>{correct ? "Correct" : answer ? "Incorrect" : "Unanswered"}</h3>
    <p>{question.explanation}</p>
    <ul>{question.options.map((option) => <li key={option.id}>
      <strong>{option.id === question.correctOptionId ? "Correct answer" : option.id === answer ? "Your answer" : "Other option"}: </strong>
      {option.text} {option.explanation}
    </li>)}</ul>
    <Citations ids={question.sourceIds} links={question.sectionLinks} />
  </section>;
}

function Practice({ initialObjective, record, study }: {
  initialObjective: string; record: (question: Question, answer: string) => void; study: () => void;
}) {
  const [objective, setObjective] = useState(initialObjective);
  const [difficulty, setDifficulty] = useState("all");
  const [index, setIndex] = useState(0);
  const [answer, setAnswer] = useState<string>();
  const [marked, setMarked] = useState(false);
  const pool = course.questions.filter((q) => (objective === "all" || q.objectiveId === objective)
    && (difficulty === "all" || q.difficulty === difficulty));
  const question = pool[index];
  const reset = (position: number) => { setIndex(position); setAnswer(undefined); setMarked(false); };
  return <>
    <div className="controls">
      <label>Objective<select value={objective} onChange={(event) => { setObjective(event.target.value); reset(0); }}>
        <option value="all">All available objectives</option>
        {[...new Set(course.questions.map((item) => item.objectiveId))].map((id) =>
          <option value={id} key={id}>{objectiveTitle(id)}</option>)}
      </select></label>
      <label>Difficulty<select value={difficulty} onChange={(event) => { setDifficulty(event.target.value); reset(0); }}>
        <option value="all">All levels</option><option value="foundation">Foundation</option>
        <option value="intermediate">Intermediate</option><option value="advanced">Advanced</option>
      </select></label>
    </div>
    {question ? <section className="panel question">
      <p className="eyebrow">Question {index + 1} of {pool.length} · {question.difficulty} · AI-generated</p>
      <Options question={question} value={answer} disabled={marked} onSelect={setAnswer} />
      <div className="actions">
        {!marked ? <button className="primary" disabled={!answer} onClick={() => {
          if (answer) { record(question, answer); setMarked(true); }
        }}>Check answer</button>
          : <><button className="primary" onClick={() => reset((index + 1) % pool.length)}>Next question</button>
            <button onClick={study}>Open study guide</button></>}
      </div>
      {marked && <div aria-live="polite"><Explanation question={question} answer={answer} /></div>}
    </section> : <p>No reviewed questions match these filters.</p>}
  </>;
}

function Exam({ active, submit, update, begin, discard }: {
  active: Attempt | null; submit: () => void; update: (fn: (value: Attempt) => Attempt) => void;
  begin: (questions: number, minutes: number) => void; discard: () => void;
}) {
  const [count, setCount] = useState(course.questions.length);
  const [minutes, setMinutes] = useState(8);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [active?.id]);
  if (!active) return <form className="panel" onSubmit={(event) => { event.preventDefault(); begin(count, minutes); }}>
    <h2>Start a timed practice attempt</h2>
    <p>The timer keeps running if you close or reload this tab. Answers and flags are saved on this browser.
      You will see explanations after submission. This is not a full AI-300 exam simulation.</p>
    <div className="controls">
      <label>Question count<input type="number" min="1" max={course.questions.length} required value={count || ""}
        onChange={(event) => setCount(Number(event.target.value))} /></label>
      <label>Duration (minutes)<input type="number" min="1" max="120" required value={minutes || ""}
        onChange={(event) => setMinutes(Number(event.target.value))} /></label>
    </div>
    <button className="primary">Start exam</button>
  </form>;
  if (active.revision !== course.revision) return <section className="panel">
    <h2>An attempt is tied to an older release</h2>
    <p>Reopen that release to resume it, or discard the unfinished attempt. Prior scores stay available.</p>
    <button onClick={discard}>Discard unfinished attempt</button>
  </section>;
  const id = active.questions[active.position];
  const question = bank.get(id);
  if (!question) return <p role="alert">This attempt refers to a question that is not available.</p>;
  const seconds = Math.max(0, Math.ceil((active.deadline - now) / 1000));
  const flagged = active.flags.includes(id);
  return <section className="panel question">
    <div className="status-row"><p className="eyebrow">Question {active.position + 1} of {active.questions.length} · AI-generated</p>
      <time role="timer" aria-label="Time remaining">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>
    </div>
    <Options question={question} value={active.answers[id]} onSelect={(answer) =>
      update((value) => ({ ...value, answers: { ...value.answers, [id]: answer } }))} />
    <div className="actions">
      <button aria-pressed={flagged} onClick={() => update((value) => ({
        ...value, flags: flagged ? value.flags.filter((flag) => flag !== id) : [...value.flags, id],
      }))}>{flagged ? "Remove review flag" : "Flag for review"}</button>
      <button className="primary" onClick={submit}>Submit exam</button>
    </div>
    <nav className="question-nav" aria-label="Exam questions">
      {active.questions.map((questionId, index) => <button key={questionId} aria-current={index === active.position ? "step" : undefined}
        aria-label={`Question ${index + 1}${active.answers[questionId] ? ", answered" : ""}${active.flags.includes(questionId) ? ", flagged" : ""}`}
        onClick={() => update((value) => ({ ...value, position: index }))}>{index + 1}{active.flags.includes(questionId) ? " ⚑" : ""}</button>)}
    </nav>
  </section>;
}

function Results({ attempts }: { attempts: ExamResult[] }) {
  return attempts.length ? <div className="stack">{[...attempts].reverse().map((entry, index) =>
    <details className="panel" key={entry.id} open={index === 0 || undefined}>
      <summary><strong>{entry.correct} / {entry.questions.length} correct</strong> · {new Date(entry.submittedAt).toLocaleString()}
        {entry.expired ? " · Time expired" : ""}</summary>
      {entry.revision === course.revision ? entry.questions.map((id) => {
        const question = bank.get(id);
        return question && <section key={id} className="review"><h3>{question.prompt}</h3>
          <Examples items={question.examples} />
          <Explanation question={question} answer={entry.answers[id]} /></section>;
      }) : <p>Score saved. Open the corresponding release to see the questions and explanations.</p>}
    </details>)}</div> : <p>No exam attempts yet.</p>;
}

function App() {
  const [loaded] = useState(load);
  const [progress, setProgress] = useState(loaded.progress);
  const [notice, setNotice] = useState(loaded.error);
  const [canSave, setCanSave] = useState(!loaded.error);
  const [page, setPage] = useState<Page>("Overview");
  const [practiceObjective, setPracticeObjective] = useState("all");
  const [search, setSearch] = useState("");
  const attempts = progress.results.length;
  const complete = course.modules.filter((module) => progress.completed.includes(module.id)).length;
  const latest = progress.results.at(-1);
  const found = course.modules.filter(({ title, summary, sections, exercise }) => [
    title, summary,
    ...sections.flatMap((section) => [section.title, ...section.paragraphs, ...exampleSearchTerms(section.examples)]),
    ...(exercise ? [exercise.title, exercise.scenario, ...exercise.tasks, ...exercise.solution,
      ...exampleSearchTerms(exercise.examples)] : []),
  ].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  useEffect(() => {
    if (!canSave) return;
    try { localStorage.setItem(storageKey, JSON.stringify(progress)); }
    catch { setNotice("Progress could not be saved in this browser. Export a backup before closing."); }
  }, [progress, canSave]);
  useEffect(() => {
    const attempt = progress.active;
    if (!attempt || attempt.revision !== course.revision) return;
    const remaining = attempt.deadline - Date.now();
    const timer = window.setTimeout(() => {
      setProgress((value) => value.active?.id === attempt.id
        ? { ...value, active: null, results: [...value.results, finishExam(course, value.active, Date.now())] }
        : value);
      setPage((value) => value === "Mock exam" ? "Results" : value);
    }, Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [progress.active?.id, progress.active?.deadline, progress.active?.revision]);
  const updateExam = (fn: (value: Attempt) => Attempt) => setProgress((current) =>
    current.active?.revision === course.revision && Date.now() < current.active.deadline
      ? { ...current, active: fn(current.active) } : current);
  function submit() {
    setProgress((current) => current.active?.revision === course.revision
      ? { ...current, active: null, results: [...current.results, finishExam(course, current.active, Date.now())] } : current);
    setPage("Results");
  }
  function exportProgress() {
    const blob = new Blob([JSON.stringify(progress, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${course.examId.toLowerCase()}-progress.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function importProgress(file: File) {
    try {
      setProgress(readProgress(await file.text(), course));
      setCanSave(true);
      setNotice("Progress imported.");
    } catch (error) {
      setNotice(`Progress was not imported: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return <div className="layout">
    <a className="skip" href="#main">Skip to content</a>
    <aside className="rail">
      <div className="brand"><span className="brand-icon" aria-hidden="true">E</span><div>Exam Studio<small>Local learning workspace</small></div></div>
      <div className="course-tile"><span className="eyebrow">Current certification</span><strong>{course.examId}</strong></div>
      <nav aria-label="Study workspace">{pages.map((item) => <button key={item} aria-current={page === item ? "page" : undefined}
        onClick={() => {
          if (item === "Practice" && page !== item) setPracticeObjective("all");
          setPage(item);
        }}>{item}</button>)}</nav>
      <div className="rail-footer">Progress stays in this browser.</div>
    </aside>
    <main id="main">
      <header className="mast"><p className="eyebrow">{course.examId} / {page}</p><span className="pill">Limited exam coverage</span></header>
      <h1>{page === "Overview" ? course.blueprint.title : page}</h1>
      {notice && <p role="status" className="notice">{notice}</p>}
      {page === "Overview" && <>
        <p className="intro">Study a source-reviewed topic, practice with original scenarios, and test yourself under a timer.</p>
        <div className="metrics">
          <div className="panel"><div className="metric">{covered} / {course.coverage.length}</div><span>Objectives covered</span></div>
          <div className="panel"><div className="metric">{complete} / {course.modules.length}</div><span>Lessons completed</span></div>
          <div className="panel"><div className="metric">{latest ? `${latest.correct} / ${latest.questions.length}` : "—"}</div><span>Latest timed score</span></div>
        </div>
        <section className="panel recommendation">
          <p className="eyebrow">Your next step</p>
          <h2>{complete < course.modules.length ? "Start with the study guide" : attempts ? "Review your exam results" : "Try a timed practice attempt"}</h2>
          <div className="actions"><button className="primary" onClick={() =>
            setPage(complete < course.modules.length ? "Study guide" : attempts ? "Results" : "Mock exam")}>Continue studying</button>
            <a href={course.blueprint.guideUrl}>Official study guide ↗</a></div>
        </section>
        <section className="stack domains"><h2>Official blueprint</h2>
          {course.blueprint.domains.map((domain) => <details className="panel" key={domain.id}>
            <summary><strong>{domain.title}</strong> · {domain.weight ? `${domain.weight.min}–${domain.weight.max}%` : "Weight unavailable"}</summary>
            <ul>{domain.objectives.map((item) => <li key={item.id}>{item.title} <span className="pill">
              {course.coverage.some((entry) => entry.objectiveId === item.id && entry.status === "covered") ? "Covered" : "Gap"}
            </span></li>)}</ul>
          </details>)}
        </section>
      </>}
      {page === "Study guide" && <>
        <label className="search">Find in study guide<input type="search" value={search} placeholder="Search lessons"
          onChange={(event) => setSearch(event.target.value)} /></label>
        {found.map((module) => <article className="panel lesson" key={module.id}>
            <p className="eyebrow">{objectiveTitle(module.objectiveId)}</p><h2>{module.title}</h2><p>{module.summary}</p>
            {module.sections.map((section) => <details key={section.title} open>
              <summary>{section.title}</summary>{section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              <Examples items={section.examples} />
              {section.figure && <SourceFigure figure={section.figure} links={section.sectionLinks} />}
              <Citations ids={section.sourceIds} links={section.sectionLinks} />
            </details>)}
            {module.exercise && <section className="guided-exercise" aria-label="Guided exercise">
              <p className="eyebrow">Guided exercise · Simulation</p>
              <h3>{module.exercise.title}</h3>
              <p><strong>No Azure subscription, account, or resources required.</strong> Use the data below. Do not run any commands or send any requests.</p>
              <p>{module.exercise.scenario}</p>
              <Examples items={module.exercise.examples} />
              <ol>{module.exercise.tasks.map((task) => <li key={task}>{task}</li>)}</ol>
              <details>
                <summary>Show worked solution</summary>
                {module.exercise.solution.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
              </details>
              <Citations ids={module.exercise.sourceIds} links={module.exercise.sectionLinks} />
            </section>}
            <div className="actions"><button className="primary" disabled={progress.completed.includes(module.id)} onClick={() => setProgress((value) =>
              value.completed.includes(module.id) ? value : { ...value, completed: [...value.completed, module.id] })}>
              {progress.completed.includes(module.id) ? "Lesson completed" : "Mark lesson complete"}</button>
              <button onClick={() => {
                setPracticeObjective(module.objectiveId);
                setPage("Practice");
              }}>Practice this slice</button></div>
          </article>)}
        {!found.length && <p>No lessons match this search.</p>}
      </>}
      {page === "Practice" && <Practice initialObjective={practiceObjective} study={() => setPage("Study guide")} record={(question, answer) => setProgress((value) => {
        const stat = Object.hasOwn(value.practice, question.objectiveId)
          ? value.practice[question.objectiveId] : { answered: 0, correct: 0 };
        return { ...value, practice: { ...value.practice, [question.objectiveId]: {
          answered: stat.answered + 1, correct: stat.correct + Number(answer === question.correctOptionId),
        } } };
      })} />}
      {page === "Mock exam" && <Exam active={progress.active} update={updateExam} submit={submit}
        discard={() => setProgress((value) => ({ ...value, active: null }))} begin={(count, minutes) => {
          try {
            const attempt = startExam(course, count, minutes, Date.now());
            setProgress((value) => ({ ...value, active: attempt }));
          } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
        }} />}
      {page === "Results" && <>
        <div className="actions transfer"><button onClick={exportProgress}>Export progress</button>
          <label className="file">Import progress (replaces current)<input type="file" accept=".json,application/json"
            onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void importProgress(file); event.currentTarget.value = ""; }} /></label></div>
        {Object.keys(progress.practice).length > 0 && <section className="panel results-summary"><h2>Practice by objective</h2>
          <ul>{Object.entries(progress.practice).map(([id, stat]) => <li key={id}>{objectiveTitle(id)}: {stat.correct} / {stat.answered} correct</li>)}</ul>
        </section>}
        <h2>Timed attempts</h2><Results attempts={progress.results} />
      </>}
    </main>
  </div>;
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing Exam Studio mount point.");
createRoot(root).render(<App />);
