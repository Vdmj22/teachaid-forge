import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { MathText } from "@/components/MathText";
import { ALL_BOARDS, matchesYear, yearList, NO_YEAR, mcqAnswerIndex, formatMcqOption, normaliseText, defaultQuestionPickerBoard, matchesBoardFilter } from "@/lib/qbank";
import { addToWorksheet, getWorksheetSections, setWorksheetSections, useQuestions, useWorksheet } from "@/lib/store";
import { BOARDS, SECTION_KEYS, type SectionKey } from "@/lib/types";
import { useSchool } from "@/lib/school";
import { useUsedQuestionIds } from "@/lib/used-questions";

const MARKS_FOR: Record<SectionKey, number[]> = { A: [1], B: [2], C: [3], D: [5], E: [4] };
const sel = "rounded-md border border-input bg-card px-2 py-1.5 text-sm";

/** Lets teachers browse the question bank from inside the Paper Designer. */
export function BankBrowserDialog({ section, onClose }: { section?: SectionKey | undefined; onClose: () => void }) {
  const all = useQuestions();
  const worksheet = useWorksheet();
  const { perms } = useSchool();
  const { usedIds } = useUsedQuestionIds();
  const bank = useMemo(
    () => (perms.subjects.length ? all.filter((q) => perms.subjects.includes(q.subject)) : all),
    [all, perms.subjects],
  );
  const [board, setBoard] = useState(defaultQuestionPickerBoard(worksheet.config.board));
  const [text, setText] = useState("");
  const [cls, setCls] = useState(worksheet.config.classLevel || "");
  const [subject, setSubject] = useState(worksheet.config.subject || "");
  const [chapter, setChapter] = useState("");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState(section ? String(MARKS_FOR[section][0]) : "");
  const [diff, setDiff] = useState("");
  const [year, setYear] = useState("");
  const [allowUsed, setAllowUsed] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const inPaper = useMemo(() => new Set(SECTION_KEYS.flatMap((k) => worksheet.sections[k])), [worksheet.sections]);
  const inPaperTexts = useMemo(() => {
    const s = new Set<string>();
    for (const q of all) {
      if (!inPaper.has(q.id)) continue;
      const norm = normaliseText(q.content);
      if (norm) s.add(norm);
    }
    return s;
  }, [all, inPaper]);
  const usedTexts = useMemo(() => {
    const s = new Set<string>();
    for (const q of all) {
      if (!usedIds.has(q.id)) continue;
      const norm = normaliseText(q.content);
      if (norm) s.add(norm);
    }
    return s;
  }, [all, usedIds]);

  const uniq = (xs: (string | undefined)[]) => Array.from(new Set(xs.filter(Boolean) as string[])).sort();
  const classes = uniq(bank.map((q) => q.classLevel));
  const scoped = useMemo(
    () => bank.filter((q) => matchesBoardFilter(q.board, board) && (!cls || q.classLevel === cls) && (!subject || q.subject === subject)),
    [bank, board, cls, subject],
  );
  const subjects = uniq(bank.filter((q) => !cls || q.classLevel === cls).map((q) => q.subject));
  const chapters = uniq(scoped.map((q) => q.chapter));
  const topics = uniq(scoped.filter((q) => !chapter || q.chapter === chapter).map((q) => q.topic));
  const years = [...uniq(scoped.flatMap((q) => yearList(q.year))).reverse(), NO_YEAR];

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase();
    return scoped.filter((q) => {
      const norm = normaliseText(q.content);
      const isUsedBefore = usedIds.has(q.id) || (norm.length > 0 && usedTexts.has(norm));
      if (!allowUsed && isUsedBefore) return false;
      return (
        (!chapter || q.chapter === chapter) &&
        (!topic || q.topic === topic) &&
        (!marks || q.marks === Number(marks)) &&
        (!diff || q.difficulty === diff) &&
        (!year || matchesYear(q.year, year)) &&
        (!t || q.content.toLowerCase().includes(t) || (q.chapter ?? "").toLowerCase().includes(t))
      );
    });
  }, [scoped, chapter, topic, marks, diff, year, text, allowUsed, usedIds, usedTexts]);
  const visible = shown.slice(0, 200);

  function add(ids: string[]) {
    let n = 0;
    const addedTexts = new Set(inPaperTexts);
    const fresh: string[] = [];
    for (const id of ids) {
      const q = bank.find((b) => b.id === id);
      if (!q || inPaper.has(id)) continue;
      const norm = normaliseText(q.content);
      if (norm && addedTexts.has(norm)) continue;
      addedTexts.add(norm);
      addToWorksheet(q);
      fresh.push(id);
      n++;
    }
    if (section && fresh.length) {
      // move freshly-added questions into the requested section
      const ws = { ...getWorksheetSections() };
      for (const k of SECTION_KEYS) ws[k] = ws[k].filter((id) => !fresh.includes(id));
      ws[section] = [...ws[section], ...fresh];
      setWorksheetSections(ws);
    }
    setPicked(new Set());
    return n;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4" role="dialog" aria-modal="true" aria-label="Add from Question Bank" onClick={onClose}>
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-border bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="font-display text-lg font-bold">Add from Question Bank{section ? ` → Section ${section}` : ""}</h2>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-muted"><X className="size-4" /></button>
        </header>
        <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search text…" className={`${sel} min-w-40 flex-1`} />
          <select aria-label="Board / exam" value={board} onChange={(e) => { setBoard(e.target.value); setChapter(""); setTopic(""); }} className={sel}><option value={ALL_BOARDS}>All boards / exams</option>{[...new Set([...BOARDS, ...bank.map((q) => q.board)])].filter((b) => Boolean(b) && b !== ALL_BOARDS).map((b) => <option key={b}>{b}</option>)}</select>
          <select aria-label="Class" value={cls} onChange={(e) => { setCls(e.target.value); setChapter(""); setTopic(""); }} className={sel}>
            <option value="">All classes</option>{classes.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Subject" value={subject} onChange={(e) => { setSubject(e.target.value); setChapter(""); setTopic(""); }} className={sel}>
            <option value="">All subjects</option>{subjects.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Chapter" value={chapter} onChange={(e) => { setChapter(e.target.value); setTopic(""); }} className={`${sel} max-w-48`}>
            <option value="">All chapters</option>{chapters.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} className={`${sel} max-w-40`}>
            <option value="">All topics</option>{topics.map((c) => <option key={c}>{c}</option>)}
          </select>
          <select aria-label="Marks" value={marks} onChange={(e) => setMarks(e.target.value)} className={sel}>
            <option value="">Any marks</option>{[1, 2, 3, 4, 5].map((m) => <option key={m} value={m}>{`${m} ${m === 1 ? "mark" : "marks"}`}</option>)}
          </select>
          <select aria-label="Difficulty" value={diff} onChange={(e) => setDiff(e.target.value)} className={sel}>
            <option value="">Any difficulty</option>{["Easy", "Medium", "Hard"].map((d) => <option key={d}>{d}</option>)}
          </select>
          <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} className={sel}>
            <option value="">Any year</option>{years.map((y) => <option key={y}>{y}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground">
          <span>{shown.length} questions match{shown.length > 200 ? " (showing first 200)" : ""}</span>
          <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
            <input type="checkbox" checked={allowUsed} onChange={(e) => setAllowUsed(e.target.checked)} />
            Show previously used questions ({usedIds.size} used in saved papers)
          </label>
          <button className="underline" onClick={() => setPicked(new Set(visible.filter((q) => !inPaper.has(q.id) && !inPaperTexts.has(normaliseText(q.content))).map((q) => q.id)))}>Select all shown</button>
        </div>
        <ul className="flex-1 divide-y divide-border overflow-y-auto px-4">
          {visible.map((q) => {
            const norm = normaliseText(q.content);
            const added = inPaper.has(q.id) || (norm.length > 0 && inPaperTexts.has(norm));
            const usedBefore = usedIds.has(q.id) || (norm.length > 0 && usedTexts.has(norm));
            return (
              <li key={q.id} className="flex gap-3 py-3">
                <input type="checkbox" disabled={added} checked={picked.has(q.id)} aria-label="Pick question"
                  onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(q.id); else s.delete(q.id); setPicked(s); }} />
                <div className="min-w-0 flex-1">
                  <MathText className="text-sm">{q.content}</MathText>
                  {q.options.length > 0 && (
                    <div className="mt-1 grid grid-cols-2 gap-x-4 text-xs">
                      {q.options.map((o, i) => <MathText key={i} className={i === mcqAnswerIndex(q.answer, q.options) ? "rounded bg-success/15 px-1 font-semibold text-success" : ""}>{formatMcqOption(o, i)}</MathText>)}
                    </div>
                  )}
                  {q.diagramDataUrl && <img src={q.diagramDataUrl} alt="Diagram" className="mt-1 max-h-24 rounded border border-border bg-white p-1.5" />}
                  <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                    <span className="rounded bg-muted px-1.5">{q.marks}M</span>
                    <span className="rounded bg-muted px-1.5">{q.difficulty}</span>
                    {q.chapter && <span className="rounded bg-muted px-1.5">{q.chapter}</span>}
                    {q.year && <span className="rounded bg-muted px-1.5">{q.year}</span>}
                    {usedBefore && <span className="rounded bg-amber-500/15 px-1.5 font-semibold text-amber-700 dark:text-amber-300">Used before</span>}
                    {added && <span className="rounded bg-primary/15 px-1.5 font-semibold text-primary">In paper</span>}
                  </div>
                </div>
                <button disabled={added} onClick={() => add([q.id])} className="self-start rounded-md border border-input px-2 py-1 text-xs hover:bg-muted disabled:opacity-50">
                  {added ? "Added" : "Add"}
                </button>
              </li>
            );
          })}
          {visible.length === 0 && <li className="py-8 text-center text-sm text-muted-foreground">No questions match these filters.</li>}
        </ul>
        <footer className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button onClick={onClose} className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">Done</button>
          <button disabled={picked.size === 0} onClick={() => add([...picked])} className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
            Add {picked.size} selected
          </button>
        </footer>
      </div>
    </div>
  );
}
