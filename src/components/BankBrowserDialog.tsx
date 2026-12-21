import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Gem, Star, X } from "lucide-react";
import { MathText } from "@/components/MathText";
import { QuestionFigure } from "@/components/QuestionFigure";
import { useDeletedSyllabusUnlocked } from "@/lib/admin-settings";
import { QUESTION_TYPES } from "@/lib/markdown";
import {
  ALL_BOARDS,
  NO_SOURCE,
  NO_YEAR,
  ONE_MARK_NON_MCQ_FILTER,
  ONE_MARK_NON_MCQ_LABEL,
  UNIQUE_QUESTION_TAG,
  dedupeUniqueQuestions,
  defaultQuestionPickerBoard,
  dupKey,
  filterChaptersForStrictSubject,
  formatMcqOption,
  formatQuestionTypeLabel,
  formatStaffQuestionId,
  hasQuestionTag,
  isDeletedSyllabusQuestion,
  matchesQuestionTypeFilter,
  matchesSourceFilter,
  matchesSubjectFilter,
  matchesTopicFilter,
  matchesYear,
  mcqAnswerIndex,
  normaliseText,
  questionChaptersInScope,
  questionMatchesScope,
  toggleQuestionTag,
  yearList,
} from "@/lib/qbank";
import { useSchool } from "@/lib/school";
import {
  addToWorksheet,
  ensureDiagramsLoaded,
  getWorksheetSections,
  setWorksheetSections,
  toggleFavorite,
  updateQuestion,
  useFavorites,
  useQuestions,
  useWorksheet,
} from "@/lib/store";
import { classList, matchesClassFilter, useCustomChapters } from "@/lib/syllabus";
import {
  boardList,
  BOARDS,
  BOOK_SOURCES,
  DIFFICULTIES,
  SECTION_KEYS,
  sourceList,
  subjectList,
  topicList,
  type SectionKey,
} from "@/lib/types";
import { useUsedQuestionIds } from "@/lib/used-questions";

const MARKS_FOR: Record<SectionKey, number[]> = { A: [1], B: [2], C: [3], D: [5], E: [4] };
const sel = "rounded-md border border-input bg-card px-2 py-1.5 text-sm";

export interface BankSwapTarget {
  section: SectionKey;
  questionId: string;
  willLockOnSave?: boolean | undefined;
  onSwapped: (newQuestionId: string) => void;
}

/** Lets teachers browse the question bank from inside the Paper Designer. */
export function BankBrowserDialog({
  section,
  swapTarget,
  onClose,
}: {
  section?: SectionKey | undefined;
  swapTarget?: BankSwapTarget | undefined;
  onClose: () => void;
}) {
  const effectiveSection = swapTarget?.section ?? section;
  const all = useQuestions();
  const worksheet = useWorksheet();
  const favorites = useFavorites();
  const custom = useCustomChapters();
  const { perms } = useSchool();
  const bank = useMemo(
    () => (perms.subjects.length ? all.filter((q) => matchesSubjectFilter(q.subject, perms.subjects)) : all),
    [all, perms.subjects],
  );
  const deletedSyllabusUnlocked = useDeletedSyllabusUnlocked();
  const [board, setBoard] = useState(defaultQuestionPickerBoard(worksheet.config.board));
  const [text, setText] = useState("");
  const [cls, setCls] = useState(worksheet.config.classLevel || "");
  const [subject, setSubject] = useState(worksheet.config.subject || "");
  const { usedIds } = useUsedQuestionIds({
    classLevel: cls || undefined,
    subject: subject || undefined,
  });
  const [chapter, setChapter] = useState("");
  const [topic, setTopic] = useState("");
  const [marks, setMarks] = useState(effectiveSection ? String(MARKS_FOR[effectiveSection][0]) : "");
  const [qtype, setQtype] = useState("");
  const [diff, setDiff] = useState("");
  const [year, setYear] = useState("");
  const [source, setSource] = useState("");
  const [allowUsed, setAllowUsed] = useState(false);
  const [uniqueOnly, setUniqueOnly] = useState(true);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [uniqueTaggedOnly, setUniqueTaggedOnly] = useState(false);
  const [includeDeletedSyllabus, setIncludeDeletedSyllabus] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [displayLimit, setDisplayLimit] = useState(200);
  const deferredText = useDeferredValue(text);
  const allowDeletedNow = deletedSyllabusUnlocked && includeDeletedSyllabus;

  const inPaper = useMemo(() => new Set(SECTION_KEYS.flatMap((k) => worksheet.sections[k])), [worksheet.sections]);
  const inPaperTexts = useMemo(() => {
    const s = new Set<string>();
    for (const q of all) if (inPaper.has(q.id) && normaliseText(q.content)) s.add(dupKey(q));
    return s;
  }, [all, inPaper]);
  const usedTexts = useMemo(() => {
    const s = new Set<string>();
    for (const q of all) if (usedIds.has(q.id) && normaliseText(q.content)) s.add(dupKey(q));
    return s;
  }, [all, usedIds]);

  const uniq = (xs: (string | undefined)[]) => Array.from(new Set(xs.filter(Boolean) as string[])).sort();
  const classes = useMemo(() => uniq(bank.flatMap((q) => classList(q.classLevel))), [bank]);
  const deletedInScopeCount = useMemo(
    () =>
      bank.filter(
        (q) =>
          isDeletedSyllabusQuestion(q) &&
          questionMatchesScope(q, {
            board,
            classLevel: cls || undefined,
            subject: subject || undefined,
          }),
      ).length,
    [bank, board, cls, subject],
  );
  const scoped = useMemo(
    () =>
      bank.filter(
        (q) =>
          (allowDeletedNow || !isDeletedSyllabusQuestion(q)) &&
          questionMatchesScope(q, {
            board,
            classLevel: cls || undefined,
            subject: subject || undefined,
          }),
      ),
    [bank, board, cls, subject, allowDeletedNow],
  );
  const subjects = useMemo(
    () => uniq(bank.filter((q) => !cls || matchesClassFilter(q.classLevel, cls)).flatMap((q) => subjectList(q.subject))),
    [bank, cls],
  );
  const chapters = useMemo(() => {
    const raw = uniq(
      scoped.flatMap((q) =>
        questionChaptersInScope(q, {
          classLevel: cls || undefined,
          subject: subject || undefined,
        }),
      ),
    );
    return filterChaptersForStrictSubject(raw, {
      board,
      classLevels: cls ? [cls] : [],
      subjects: subject ? [subject] : [],
      custom,
    });
  }, [scoped, board, cls, subject, custom]);
  const topics = useMemo(
    () =>
      uniq(
        scoped
          .filter(
            (q) =>
              !chapter ||
              questionMatchesScope(q, {
                classLevel: cls || undefined,
                subject: subject || undefined,
                chapter,
              }),
          )
          .flatMap((q) => topicList(q.topic)),
      ),
    [scoped, cls, subject, chapter],
  );
  const years = useMemo(() => [...uniq(scoped.flatMap((q) => yearList(q.year))).reverse(), NO_YEAR], [scoped]);
  const sources = useMemo(
    () => [...Array.from(new Set([...BOOK_SOURCES, ...bank.flatMap((q) => sourceList(q.source))])), NO_SOURCE],
    [bank],
  );

  const uniqueTaggedCount = useMemo(
    () => bank.filter((q) => hasQuestionTag(q, UNIQUE_QUESTION_TAG)).length,
    [bank],
  );

  const shown = useMemo(() => {
    const t = deferredText.trim().toLowerCase();
    const list = scoped.filter((q) => {
      const hasText = Boolean(normaliseText(q.content));
      const norm = hasText ? dupKey(q) : "";
      const isUsedBefore = usedIds.has(q.id) || (norm.length > 0 && usedTexts.has(norm));
      if (!allowUsed && isUsedBefore) return false;
      if (favoritesOnly && !favorites.has(q.id)) return false;
      if (uniqueTaggedOnly && !hasQuestionTag(q, UNIQUE_QUESTION_TAG)) return false;
      const marksOk = !marks || (marks === "5+" ? q.marks >= 5 : q.marks === Number(marks));
      return (
        (!chapter ||
          questionMatchesScope(q, {
            classLevel: cls || undefined,
            subject: subject || undefined,
            chapter,
          })) &&
        (!topic || matchesTopicFilter(q.topic, topic)) &&
        marksOk &&
        (!qtype || matchesQuestionTypeFilter(q, qtype)) &&
        (!diff || q.difficulty === diff) &&
        (!year || matchesYear(q.year, year)) &&
        (!source || matchesSourceFilter(q.source, source)) &&
        (!t ||
          q.content.toLowerCase().includes(t) ||
          (q.chapter ?? "").toLowerCase().includes(t) ||
          (q.source ?? "").toLowerCase().includes(t))
      );
    });
    return uniqueOnly ? dedupeUniqueQuestions(list) : list;
  }, [scoped, cls, subject, chapter, topic, marks, qtype, diff, year, source, deferredText, allowUsed, uniqueOnly, favoritesOnly, uniqueTaggedOnly, favorites, usedIds, usedTexts]);

  useEffect(() => {
    setDisplayLimit(200);
  }, [board, cls, subject, chapter, topic, marks, qtype, diff, year, source, deferredText, allowUsed, uniqueOnly, favoritesOnly, uniqueTaggedOnly, allowDeletedNow]);

  const visible = useMemo(() => shown.slice(0, displayLimit), [shown, displayLimit]);

  useEffect(() => {
    void ensureDiagramsLoaded(visible.map((q) => q.id));
  }, [visible]);

  function add(ids: string[]) {
    let n = 0;
    const addedTexts = new Set(inPaperTexts);
    const fresh: string[] = [];
    for (const id of ids) {
      const q = bank.find((b) => b.id === id);
      if (!q || inPaper.has(id)) continue;
      const norm = dupKey(q);
      if (norm && addedTexts.has(norm)) continue;
      addedTexts.add(norm);
      addToWorksheet(q);
      fresh.push(id);
      n++;
    }
    if (section && fresh.length) {
      const ws = { ...getWorksheetSections() };
      for (const k of SECTION_KEYS) ws[k] = ws[k].filter((id) => !fresh.includes(id));
      ws[section] = [...ws[section], ...fresh];
      setWorksheetSections(ws);
    }
    setPicked(new Set());
    return n;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add from Question Bank"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-border px-4 py-3">
          <div>
            <h2 className="font-display text-lg font-bold">
              {swapTarget
                ? `Swap question in Section ${swapTarget.section}`
                : `Add from Question Bank${effectiveSection ? ` → Section ${effectiveSection}` : ""}`}
            </h2>
            {swapTarget && (
              <p className="text-xs text-muted-foreground">
                {swapTarget.willLockOnSave
                  ? "Pick 1 replacement question. Saving this swap uses your final Teacher post-save edit session."
                  : "Pick 1 replacement question from the bank."}
              </p>
            )}
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded p-1 hover:bg-muted">
            <X className="size-4" />
          </button>
        </header>
        <div className="flex flex-wrap gap-2 border-b border-border px-4 py-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search text…"
            className={`${sel} min-w-40 flex-1`}
          />
          <select
            aria-label="Board / exam"
            value={board}
            onChange={(e) => {
              setBoard(e.target.value);
              setChapter("");
              setTopic("");
            }}
            className={sel}
          >
            <option value={ALL_BOARDS}>All boards / exams</option>
            {[...new Set([...BOARDS, ...bank.flatMap((q) => boardList(q.board))])]
              .filter((b) => Boolean(b) && b !== ALL_BOARDS)
              .map((b) => (
                <option key={b}>{b}</option>
              ))}
          </select>
          <select
            aria-label="Class"
            value={cls}
            onChange={(e) => {
              setCls(e.target.value);
              setChapter("");
              setTopic("");
            }}
            className={sel}
          >
            <option value="">All classes</option>
            {classes.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Subject"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setChapter("");
              setTopic("");
            }}
            className={sel}
          >
            <option value="">All subjects</option>
            {subjects.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select
            aria-label="Chapter"
            value={chapter}
            onChange={(e) => {
              setChapter(e.target.value);
              setTopic("");
            }}
            className={`${sel} max-w-48`}
          >
            <option value="">All chapters</option>
            {chapters.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select aria-label="Topic" value={topic} onChange={(e) => setTopic(e.target.value)} className={`${sel} max-w-40`}>
            <option value="">All topics</option>
            {topics.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select aria-label="Marks" value={marks} onChange={(e) => setMarks(e.target.value)} className={sel}>
            <option value="">Any marks</option>
            {[1, 2, 3, 4].map((m) => (
              <option key={m} value={m}>{`${m} ${m === 1 ? "mark" : "marks"}`}</option>
            ))}
            <option value="5+">5+ marks</option>
          </select>
          <select aria-label="Question type" value={qtype} onChange={(e) => setQtype(e.target.value)} className={sel}>
            <option value="">Any type</option>
            <option value={ONE_MARK_NON_MCQ_FILTER}>{ONE_MARK_NON_MCQ_LABEL}</option>
            {QUESTION_TYPES.map((qt) => (
              <option key={qt} value={qt}>
                {qt}
              </option>
            ))}
          </select>
          <select aria-label="Difficulty" value={diff} onChange={(e) => setDiff(e.target.value)} className={sel}>
            <option value="">Any difficulty</option>
            {DIFFICULTIES.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} className={sel}>
            <option value="">Any year</option>
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <select aria-label="Book / Source" value={source} onChange={(e) => setSource(e.target.value)} className={sel}>
            <option value="">All books / sources</option>
            {sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground">
          <span>
            {shown.length} questions match{shown.length > visible.length ? ` (showing ${visible.length})` : ""}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input type="checkbox" checked={uniqueOnly} onChange={(e) => setUniqueOnly(e.target.checked)} />
              Hide duplicates
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input type="checkbox" checked={favoritesOnly} onChange={(e) => setFavoritesOnly(e.target.checked)} />
              Favorites ({favorites.size})
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input type="checkbox" checked={uniqueTaggedOnly} onChange={(e) => setUniqueTaggedOnly(e.target.checked)} />
              Unique tagged ({uniqueTaggedCount})
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
              <input type="checkbox" checked={allowUsed} onChange={(e) => setAllowUsed(e.target.checked)} />
              Include used ({usedIds.size})
            </label>
            {deletedSyllabusUnlocked && (
              <label className="flex cursor-pointer items-center gap-1.5 text-foreground">
                <input
                  type="checkbox"
                  checked={includeDeletedSyllabus}
                  onChange={(e) => setIncludeDeletedSyllabus(e.target.checked)}
                />
                Include Deleted Syllabus ({deletedInScopeCount})
              </label>
            )}
          </div>
          {!swapTarget && (
            <button
              className="underline"
              onClick={() =>
                setPicked(
                  new Set(visible.filter((q) => !inPaper.has(q.id) && !inPaperTexts.has(dupKey(q))).map((q) => q.id)),
                )
              }
            >
              Select all shown
            </button>
          )}
        </div>
        <ul className="flex-1 divide-y divide-border overflow-y-auto px-4">
          {visible.map((q) => {
            const norm = dupKey(q);
            const added = inPaper.has(q.id) || (norm.length > 0 && inPaperTexts.has(norm));
            const usedBefore = usedIds.has(q.id) || (norm.length > 0 && usedTexts.has(norm));
            const fav = favorites.has(q.id);
            const isUnique = hasQuestionTag(q, UNIQUE_QUESTION_TAG);
            return (
              <li key={q.id} className="flex gap-3 py-3 [content-visibility:auto] [contain-intrinsic-size:auto_140px]">
                {!swapTarget && (
                  <input
                    type="checkbox"
                    disabled={added}
                    checked={picked.has(q.id)}
                    aria-label="Pick question"
                    onChange={(e) => {
                      const s = new Set(picked);
                      if (e.target.checked) s.add(q.id);
                      else s.delete(q.id);
                      setPicked(s);
                    }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <MathText className="text-sm">{q.content}</MathText>
                  {q.options.length > 0 && (
                    <div className="mt-1 grid grid-cols-2 gap-x-4 text-xs">
                      {q.options.map((o, i) => (
                        <MathText
                          key={i}
                          className={
                            i === mcqAnswerIndex(q.answer, q.options)
                              ? "rounded bg-success/15 px-1 font-semibold text-success"
                              : ""
                          }
                        >
                          {formatMcqOption(o, i)}
                        </MathText>
                      ))}
                    </div>
                  )}
                  {(q.figureSvg?.trim() || q.diagramDataUrl) && (
                    <QuestionFigure
                      figureSvg={q.figureSvg}
                      diagramDataUrl={q.diagramDataUrl}
                      alt={q.figureDescription || "Diagram"}
                      className="mt-1 max-w-full rounded border border-border bg-white object-contain"
                    />
                  )}
                  <div className="mt-1 flex flex-wrap gap-1 text-[11px] text-muted-foreground">
                    <span className="rounded border border-border bg-muted/80 px-1.5 font-mono text-[10px] font-medium">
                      {formatStaffQuestionId(q)}
                    </span>
                    <span className="rounded bg-muted px-1.5">{q.marks}M</span>
                    <span className="rounded border border-border bg-card px-1.5 font-medium text-foreground">
                      {formatQuestionTypeLabel(q)}
                    </span>
                    <span
                      className={`rounded px-1.5 ${
                        q.difficulty === "HOTS"
                          ? "bg-violet-500/15 font-semibold text-violet-700 dark:text-violet-300"
                          : "bg-muted"
                      }`}
                    >
                      {q.difficulty}
                    </span>
                    {isUnique && (
                      <span className="rounded bg-primary/15 px-1.5 font-semibold text-primary">Unique</span>
                    )}
                    {q.chapter && <span className="rounded bg-muted px-1.5">{q.chapter}</span>}
                    {q.source && <span className="rounded bg-muted px-1.5">{q.source}</span>}
                    {q.year && <span className="rounded bg-muted px-1.5">{q.year}</span>}
                    {usedBefore && (
                      <span className="rounded bg-amber-500/15 px-1.5 font-semibold text-amber-700 dark:text-amber-300">
                        Used before
                      </span>
                    )}
                    {added && (
                      <span className="rounded bg-primary/15 px-1.5 font-semibold text-primary">In paper</span>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-start gap-1">
                  <button
                    type="button"
                    aria-label={fav ? "Remove from favorites" : "Add to favorites"}
                    onClick={() => toggleFavorite(q.id)}
                    className={`rounded-md p-1 hover:bg-muted ${
                      fav ? "text-amber-500" : "text-muted-foreground"
                    }`}
                  >
                    <Star className={`size-4 ${fav ? "fill-amber-500" : ""}`} />
                  </button>
                  <button
                    type="button"
                    aria-label={isUnique ? "Remove Unique tag" : "Tag as Unique question"}
                    onClick={() => {
                      const { tags } = toggleQuestionTag(q.tags, UNIQUE_QUESTION_TAG);
                      updateQuestion(q.id, { tags });
                    }}
                    className={`rounded-md p-1 hover:bg-muted ${
                      isUnique ? "text-primary" : "text-muted-foreground"
                    }`}
                  >
                    <Gem className="size-4" />
                  </button>
                  <button
                    disabled={added}
                    onClick={() => {
                      if (swapTarget) {
                        swapTarget.onSwapped(q.id);
                        onClose();
                      } else {
                        add([q.id]);
                      }
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
                      swapTarget
                        ? "bg-primary text-primary-foreground hover:opacity-90"
                        : "border border-input hover:bg-muted"
                    }`}
                  >
                    {added ? "In paper" : swapTarget ? "Swap in" : "Add"}
                  </button>
                </div>
              </li>
            );
          })}
          {visible.length === 0 && (
            <li className="py-8 text-center text-sm text-muted-foreground">No questions match these filters.</li>
          )}
          {visible.length < shown.length && (
            <li className="py-3 text-center">
              <button
                type="button"
                onClick={() => setDisplayLimit((n) => n + 200)}
                className="rounded-md border border-input px-4 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Show 200 more ({shown.length - visible.length} remaining)
              </button>
            </li>
          )}
        </ul>
        <footer className="flex items-center justify-end gap-2 border-t border-border px-4 py-3">
          <button onClick={onClose} className="rounded-md border border-input px-3 py-2 text-sm hover:bg-muted">
            {swapTarget ? "Cancel" : "Done"}
          </button>
          {!swapTarget && (
            <button
              disabled={picked.size === 0}
              onClick={() => add([...picked])}
              className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              Add {picked.size} selected
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
