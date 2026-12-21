import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ArrowDown, ArrowUp, Gem, RefreshCw, Shuffle, Star, Trash2, X } from "lucide-react";
import { MathText } from "@/components/MathText";
import { QUESTION_TYPES } from "@/lib/markdown";
import { useDeletedSyllabusUnlocked } from "@/lib/admin-settings";
import {
  ALL_BOARDS,
  NO_SOURCE,
  ONE_MARK_NON_MCQ_FILTER,
  ONE_MARK_NON_MCQ_LABEL,
  UNIQUE_QUESTION_TAG,
  autoSelect,
  buildInstructionsFromSections,
  defaultQuestionPickerBoard,
  dupKey,
  eligiblePool,
  filterChaptersForStrictSubject,
  formatQuestionTypeLabel,
  hasQuestionTag,
  isDeletedSyllabusQuestion,
  matchesBoardFilter,
  matchesSourceFilter,
  matchesSubjectFilter,
  normaliseText,
  questionChaptersInScope,
  questionMatchesScope,
  scaleDistribution,
  timeForMarks,
  titleFromChapters,
  yearList,
  type AutoSelectCriteria,
} from "@/lib/qbank";
import { chaptersFor, matchesClassFilter, useCustomChapters } from "@/lib/syllabus";
import {
  boardList,
  BOARDS,
  BOOK_SOURCES,
  CLASS_LEVELS,
  DIFFICULTIES,
  SECTION_KEYS,
  sourceList,
  SUBJECTS,
  type Difficulty,
  type Question,
} from "@/lib/types";
import { useSchool } from "@/lib/school";
import {
  addToWorksheet,
  clearWorksheet,
  ensureDiagramsLoaded,
  sectionForMarks,
  setPaperConfig,
  useFavorites,
  useQuestions,
  useWorksheet,
} from "@/lib/store";
import { useUsedQuestionIds } from "@/lib/used-questions";

const field =
  "rounded-md border border-input bg-card px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-ring/40";
const MARK_VALUES = [1, 2, 3, 4, 5, 6];

export function AutoSelectDialog({
  defaults,
  onClose,
}: {
  defaults: { board: string; classLevel: string; subject: string };
  onClose: () => void;
}) {
  const bank = useQuestions();
  const worksheet = useWorksheet();
  const favorites = useFavorites();
  const custom = useCustomChapters();
  const { perms } = useSchool();
  const subjectOptions = perms.subjects.length ? perms.subjects : SUBJECTS;
  const [board, setBoard] = useState(defaultQuestionPickerBoard(defaults.board));
  const [classLevel, setClassLevel] = useState(defaults.classLevel || "Class 10");
  const [subject, setSubject] = useState(() => {
    const want = defaults.subject || "Mathematics";
    return perms.subjects.length && !perms.subjects.includes(want) ? perms.subjects[0]! : want;
  });
  const { usedIds } = useUsedQuestionIds({ classLevel, subject });
  const deletedSyllabusUnlocked = useDeletedSyllabusUnlocked();
  const [chapters, setChapters] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [source, setSource] = useState("");
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [dist, setDist] = useState<Record<number, number>>({ 1: 20, 2: 5, 3: 6, 4: 3, 5: 4 });
  const [useDiff, setUseDiff] = useState(false);
  const [diffFilter, setDiffFilter] = useState<"" | Difficulty>("");
  const [diff, setDiff] = useState<Record<Difficulty, number>>({ Easy: 30, Medium: 50, Hard: 20, HOTS: 0 });
  const [allowRepeats, setAllowRepeats] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [uniqueTaggedOnly, setUniqueTaggedOnly] = useState(false);
  const [includeDeletedSyllabus, setIncludeDeletedSyllabus] = useState(false);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 100000));
  const [picked, setPicked] = useState<Question[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [acceptedShortfall, setAcceptedShortfall] = useState(false);
  const [grouping, setGrouping] = useState<"question" | "topic">("question");

  const allowDeletedNow = deletedSyllabusUnlocked && includeDeletedSyllabus;

  const deletedInScopeCount = useMemo(
    () =>
      bank.filter(
        (q) =>
          isDeletedSyllabusQuestion(q) &&
          questionMatchesScope(q, { board, classLevel, subject }),
      ).length,
    [bank, board, classLevel, subject],
  );

  const uniqueTaggedCount = useMemo(
    () => bank.filter((q) => (allowDeletedNow || !isDeletedSyllabusQuestion(q)) && hasQuestionTag(q, UNIQUE_QUESTION_TAG)).length,
    [bank, allowDeletedNow],
  );

  const sourceOptions = useMemo(
    () => [...Array.from(new Set([...BOOK_SOURCES, ...bank.flatMap((q) => sourceList(q.source))])), NO_SOURCE],
    [bank],
  );

  const sourceBank = useMemo(
    () =>
      bank.filter((q) => {
        if (!allowDeletedNow && isDeletedSyllabusQuestion(q)) return false;
        if (favoritesOnly && !favorites.has(q.id)) return false;
        if (uniqueTaggedOnly && !hasQuestionTag(q, UNIQUE_QUESTION_TAG)) return false;
        if (diffFilter && q.difficulty !== diffFilter) return false;
        if (source && !matchesSourceFilter(q.source, source)) return false;
        return true;
      }),
    [bank, allowDeletedNow, favoritesOnly, uniqueTaggedOnly, diffFilter, source, favorites],
  );

  const yearOptions = useMemo(() => {
    const ys = new Set<string>();
    sourceBank
      .filter(
        (q) =>
          matchesClassFilter(q.classLevel, classLevel) &&
          matchesSubjectFilter(q.subject, subject) &&
          matchesBoardFilter(q.board, board),
      )
      .forEach((q) => yearList(q.year).forEach((y) => /^\d{4}$/.test(y) && ys.add(y)));
    return [...ys].sort();
  }, [sourceBank, board, classLevel, subject]);
  const fromIdx = yearFrom ? Math.max(0, yearOptions.indexOf(yearFrom)) : 0;
  const toIdx = yearTo && yearOptions.includes(yearTo) ? yearOptions.indexOf(yearTo) : yearOptions.length - 1;

  const inPaper = useMemo(() => SECTION_KEYS.flatMap((s) => worksheet.sections[s]), [worksheet.sections]);
  const excludedIds = useMemo(
    () => (allowRepeats ? [] : Array.from(new Set([...inPaper, ...usedIds]))),
    [allowRepeats, inPaper, usedIds],
  );
  const chapterCounts = useMemo(() => {
    const excludedSet = new Set(excludedIds);
    const excludedKeys = new Set<string>();
    if (excludedSet.size) {
      for (const q of bank) {
        if (excludedSet.has(q.id) && normaliseText(q.content)) excludedKeys.add(dupKey(q));
      }
    }
    const seenUnique = new Set<string>();
    const counts = new Map<string, number>();
    for (const q of sourceBank) {
      if (!questionMatchesScope(q, { board, classLevel, subject })) {
        continue;
      }
      if (excludedSet.has(q.id)) continue;
      const key = dupKey(q);
      if (excludedKeys.size && normaliseText(q.content) && excludedKeys.has(key)) continue;
      if (seenUnique.has(key)) continue;
      seenUnique.add(key);
      for (const ch of questionChaptersInScope(q, { classLevel, subject })) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
    }
    return counts;
  }, [bank, sourceBank, board, classLevel, subject, excludedIds]);

  const chapterOptions = useMemo(() => {
    const syl = chaptersFor(board, classLevel, subject, custom)
      .map((c) => c.name)
      .filter((name) => (chapterCounts.get(name) ?? 0) > 0);
    const sylSet = new Set(syl.map((n) => n.toLowerCase()));
    const rawExtra = Array.from(chapterCounts.keys())
      .filter((name) => (chapterCounts.get(name) ?? 0) > 0 && !sylSet.has(name.toLowerCase()))
      .sort();
    const extra = filterChaptersForStrictSubject(rawExtra, {
      board,
      classLevels: [classLevel],
      subjects: [subject],
      custom,
    });
    return [...syl, ...extra];
  }, [board, classLevel, subject, custom, chapterCounts]);

  const criteria: AutoSelectCriteria = {
    board,
    classLevel,
    subject,
    chapters,
    topics: [],
    types,
    yearFrom,
    yearTo,
    distribution: dist,
    difficulty: useDiff ? diff : null,
    excludeIds: excludedIds,
    seed,
    includeDeletedSyllabus: allowDeletedNow,
  };
  const pool = useMemo(
    () => eligiblePool(sourceBank, criteria),
    [sourceBank, board, classLevel, subject, chapters, types, yearFrom, yearTo, excludedIds, allowDeletedNow], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const availability = useMemo(() => {
    const m: Record<number, number> = {};
    pool.forEach((q) => (m[q.marks] = (m[q.marks] ?? 0) + 1));
    return m;
  }, [pool]);
  const availableDiff = useMemo(() => {
    const m: Record<Difficulty, number> = { Easy: 0, Medium: 0, Hard: 0, HOTS: 0 };
    pool.forEach((q) => {
      if (q.difficulty in m) m[q.difficulty] += 1;
    });
    return m;
  }, [pool]);

  useEffect(() => {
    if (picked?.length) void ensureDiagramsLoaded(picked.map((q) => q.id));
  }, [picked]);

  const totalWanted = MARK_VALUES.reduce((s, m) => s + m * (dist[m] ?? 0), 0);
  const diffSum = diff.Easy + diff.Medium + diff.Hard + diff.HOTS;

  function generate(fixedSeed?: number) {
    const nextSeed = fixedSeed ?? Math.floor(Math.random() * 1_000_000_000);
    setSeed(nextSeed);
    if (!chapters.length) {
      toast.error("Choose at least one chapter.");
      return;
    }
    if (useDiff && diffSum !== 100) {
      toast.error("Difficulty percentages must add up to 100.");
      return;
    }
    const res = autoSelect(sourceBank, { ...criteria, seed: nextSeed });
    let list = res.picked;
    if (grouping === "topic") {
      list = chapters.flatMap((c) => list.filter((q) => q.chapter === c));
    }
    setPicked(list);
    setWarnings(res.warnings);
    setAcceptedShortfall(false);
  }

  function replace(i: number) {
    if (!picked) return;
    const cur = picked[i]!;
    const used = new Set(picked.map((q) => q.id));
    const usedText = new Set(picked.map((q) => dupKey(q)));
    const alt = pool.filter(
      (q) => q.marks === cur.marks && !used.has(q.id) && !usedText.has(dupKey(q)),
    );
    const sameDiff = alt.filter((q) => q.difficulty === cur.difficulty);
    const choice = (sameDiff.length ? sameDiff : alt)[
      Math.floor(Math.random() * (sameDiff.length || alt.length))
    ];
    if (!choice) {
      toast.error(`No other ${cur.marks}-mark question available in the selected chapters.`);
      return;
    }
    setPicked(picked.map((q, j) => (j === i ? choice : q)));
  }

  function move(i: number, d: -1 | 1) {
    if (!picked) return;
    const j = i + d;
    if (j < 0 || j >= picked.length) return;
    const next = [...picked];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setPicked(next);
  }

  function addManual(id: string) {
    const q = pool.find((x) => x.id === id);
    if (q && picked && !picked.some((p) => p.id === id)) setPicked([...picked, q]);
  }

  function transfer() {
    if (!picked?.length) return;
    const marks = picked.reduce((s, q) => s + q.marks, 0);
    const bySec: Record<(typeof SECTION_KEYS)[number], Question[]> = { A: [], B: [], C: [], D: [], E: [] };
    for (const q of picked) {
      bySec[sectionForMarks(q.marks)].push(q);
    }
    const instructions = buildInstructionsFromSections(bySec, { mode: "board" });
    window.dispatchEvent(new Event("examforge:new-paper"));
    clearWorksheet();
    setPaperConfig({
      board: board === ALL_BOARDS ? [...new Set(picked.flatMap((q) => boardList(q.board)))].join(", ") : board,
      classLevel: classLevel.trim(),
      subject: subject.trim(),
      allowMultiScope: false,
      examTitle: titleFromChapters(chapters, marks),
      time: timeForMarks(marks),
      maxMarks: String(marks),
      instructions,
      instructionsLocked: false,
      paperMode: "board",
      isGenerated: true,
      postSaveEditUsed: false,
      hasUsedSingleEdit: false,
    });
    picked.forEach((q) => addToWorksheet(q));
    toast.success(`New paper created with ${picked.length} questions (${marks} marks).`);
    onClose();
  }

  const summary = useMemo(() => {
    return chapters.map((c) => {
      const avail = pool.filter((q) => q.chapter === c).length;
      const sel = (picked ?? []).filter((q) => q.chapter === c);
      return { c, avail, sel: sel.length, marks: sel.reduce((s, q) => s + q.marks, 0) };
    });
  }, [chapters, pool, picked]);
  const pickedMarks = (picked ?? []).reduce((s, q) => s + q.marks, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-3"
      role="dialog"
      aria-label="Auto-select questions"
    >
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col rounded-xl border border-border bg-card shadow-paper">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <div>
            <h2 className="font-display text-lg font-bold">Auto-select questions</h2>
            <p className="text-xs text-muted-foreground">
              Picks unique questions only from your bank and the chapters you choose.
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-2 hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
        <div className="grid flex-1 gap-4 overflow-auto p-5 lg:grid-cols-[340px_1fr]">
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Board"
                className={field}
                value={board}
                onChange={(e) => {
                  setBoard(e.target.value);
                  setChapters([]);
                }}
              >
                <option value={ALL_BOARDS}>All boards</option>
                {BOARDS.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
              <select
                aria-label="Class"
                className={field}
                value={classLevel}
                onChange={(e) => {
                  setClassLevel(e.target.value);
                  setChapters([]);
                }}
              >
                {CLASS_LEVELS.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
              <select
                aria-label="Subject"
                className={field}
                value={subject}
                onChange={(e) => {
                  setSubject(e.target.value);
                  setChapters([]);
                }}
              >
                {subjectOptions.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </div>
            <select
              aria-label="Book / Source"
              className={`${field} w-full`}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">All books / sources</option>
              {sourceOptions.map((s) => (
                <option key={s} value={s}>
                  Book / Source: {s}
                </option>
              ))}
            </select>
            <div className="rounded-md border border-border p-2">
              <div className="mb-1 flex items-center justify-between text-xs font-semibold">
                <span>Chapters ({chapters.length})</span>
                <span className="flex gap-2">
                  <button className="text-primary" onClick={() => setChapters(chapterOptions)}>
                    All
                  </button>
                  <button className="text-muted-foreground" onClick={() => setChapters([])}>
                    None
                  </button>
                </span>
              </div>
              <div className="max-h-44 space-y-0.5 overflow-auto pr-2">
                {chapterOptions.length === 0 && (
                  <p className="text-xs text-muted-foreground">No chapters configured or found for this class and subject.</p>
                )}
                {chapterOptions.map((c) => {
                  const n = chapterCounts.get(c) ?? 0;
                  return (
                    <label key={c} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={chapters.includes(c)}
                        onChange={(e) =>
                          setChapters(e.target.checked ? [...chapters, c] : chapters.filter((x) => x !== c))
                        }
                      />
                      <span className="flex-1">{c}</span>
                      <span className="text-muted-foreground">{n}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="rounded-md border border-border p-2">
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold">Total marks</span>
                <input
                  type="number"
                  min={1}
                  aria-label="Total marks"
                  className={`${field} w-20`}
                  value={totalWanted}
                  onChange={(e) => setDist(scaleDistribution(Math.max(1, Number(e.target.value) || 0)))}
                />
                {[20, 25, 30, 40, 50, 80].map((t) => (
                  <button
                    key={t}
                    onClick={() => setDist(scaleDistribution(t))}
                    className={`rounded-full border px-2 py-0.5 ${
                      totalWanted === t ? "border-primary bg-primary/10 text-primary" : "border-border"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <p className="mb-1 text-xs font-semibold">
                Questions per marks · target {totalWanted} marks{" "}
                <span className="font-normal text-muted-foreground">(edit any box)</span>
              </p>
              <div className="grid grid-cols-3 gap-2">
                {MARK_VALUES.map((m) => (
                  <label key={m} className="text-xs">
                    {m}-mark <span className="text-muted-foreground">({availability[m] ?? 0} avail.)</span>
                    <input
                      type="number"
                      min={0}
                      aria-label={`${m}-mark questions`}
                      className={`${field} w-full`}
                      value={dist[m] ?? 0}
                      onChange={(e) => setDist({ ...dist, [m]: Math.max(0, Number(e.target.value)) })}
                    />
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2 rounded-md border border-border p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={useDiff}
                    onChange={(e) => {
                      setUseDiff(e.target.checked);
                      if (e.target.checked) setDiffFilter("");
                    }}
                  />{" "}
                  Difficulty mix (%)
                </label>
                {!useDiff && (
                  <select
                    aria-label="Difficulty filter"
                    value={diffFilter}
                    onChange={(e) => setDiffFilter(e.target.value as "" | Difficulty)}
                    className={`${field} py-1 text-xs`}
                  >
                    <option value="">Any difficulty</option>
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {useDiff && (
                <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {DIFFICULTIES.map((d) => (
                    <label key={d} className="text-xs">
                      {d} <span className="text-muted-foreground">({availableDiff[d]})</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className={`${field} w-full`}
                        value={diff[d]}
                        onChange={(e) => setDiff({ ...diff, [d]: Number(e.target.value) })}
                      />
                    </label>
                  ))}
                  {diffSum !== 100 && (
                    <p className="col-span-full text-xs text-destructive">Adds up to {diffSum}%, must be 100%.</p>
                  )}
                </div>
              )}
            </div>
            <div className="rounded-md border border-border p-2">
              <p className="mb-1 text-xs font-semibold">Question types (optional)</p>
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setTypes(
                      types.includes(ONE_MARK_NON_MCQ_FILTER)
                        ? types.filter((x) => x !== ONE_MARK_NON_MCQ_FILTER)
                        : [...types, ONE_MARK_NON_MCQ_FILTER],
                    )
                  }
                  className={`rounded-full border px-2 py-0.5 text-xs ${
                    types.includes(ONE_MARK_NON_MCQ_FILTER)
                      ? "border-primary bg-primary/10 font-semibold text-primary"
                      : "border-border"
                  }`}
                >
                  {ONE_MARK_NON_MCQ_LABEL}
                </button>
                {QUESTION_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTypes(types.includes(t) ? types.filter((x) => x !== t) : [...types, t])}
                    className={`rounded-full border px-2 py-0.5 text-xs ${
                      types.includes(t) ? "border-primary bg-primary/10 text-primary" : "border-border"
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <div className="mt-2 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Year range</span>
                  <span>
                    {yearFrom || yearTo ? `${yearOptions[fromIdx] ?? "?"} – ${yearOptions[toIdx] ?? "?"}` : "Any year"}
                    {(yearFrom || yearTo) && (
                      <button
                        className="ml-2 text-primary"
                        onClick={() => {
                          setYearFrom("");
                          setYearTo("");
                        }}
                      >
                        Clear
                      </button>
                    )}
                  </span>
                </div>
                {yearOptions.length < 2 ? (
                  <p className="text-muted-foreground">
                    {yearOptions.length ? `Only ${yearOptions[0]} found.` : "No years tagged for this class and subject."}
                  </p>
                ) : (
                  <>
                    <label className="flex items-center gap-2">
                      From
                      <input
                        type="range"
                        aria-label="Year from"
                        className="flex-1 accent-primary"
                        min={0}
                        max={yearOptions.length - 1}
                        value={fromIdx}
                        onChange={(e) => {
                          const i = Number(e.target.value);
                          setYearFrom(yearOptions[i]!);
                          if (i > toIdx) setYearTo(yearOptions[i]!);
                          else if (!yearTo) setYearTo(yearOptions[toIdx]!);
                        }}
                      />
                    </label>
                    <label className="flex items-center gap-2">
                      To&nbsp;&nbsp;&nbsp;
                      <input
                        type="range"
                        aria-label="Year to"
                        className="flex-1 accent-primary"
                        min={0}
                        max={yearOptions.length - 1}
                        value={toIdx}
                        onChange={(e) => {
                          const i = Number(e.target.value);
                          setYearTo(yearOptions[i]!);
                          if (i < fromIdx) setYearFrom(yearOptions[i]!);
                          else if (!yearFrom) setYearFrom(yearOptions[fromIdx]!);
                        }}
                      />
                    </label>
                    <p className="text-muted-foreground">Includes a question if any of its years is in the range.</p>
                  </>
                )}
              </div>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={favoritesOnly}
                  onChange={(e) => setFavoritesOnly(e.target.checked)}
                />
                <Star className="size-3.5 text-amber-500" />
                <span>Favorites only ({favorites.size} starred)</span>
              </label>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={uniqueTaggedOnly}
                  onChange={(e) => setUniqueTaggedOnly(e.target.checked)}
                />
                <Gem className="size-3.5 text-primary" />
                <span>Unique tagged only ({uniqueTaggedCount} tagged)</span>
              </label>
              <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={allowRepeats}
                  onChange={(e) => setAllowRepeats(e.target.checked)}
                />
                <span>
                  Allow previously used questions (repeats)
                  {usedIds.size > 0 && !allowRepeats && (
                    <span className="ml-1 text-muted-foreground">· {usedIds.size} used excluded</span>
                  )}
                </span>
              </label>
              {deletedSyllabusUnlocked && (
                <label className="mt-2 flex cursor-pointer items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={includeDeletedSyllabus}
                    onChange={(e) => setIncludeDeletedSyllabus(e.target.checked)}
                  />
                  <span>
                    Include Deleted Syllabus ({deletedInScopeCount})
                  </span>
                </label>
              )}
              <label className="mt-2 flex items-center gap-2 text-xs">
                Seed{" "}
                <input
                  type="number"
                  className={`${field} w-24`}
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value))}
                />
                <span className="text-muted-foreground">same seed = same paper</span>
              </label>
            </div>
            <div className="rounded-md border border-border p-2">
              <p className="mb-1 text-xs font-semibold">Paper style</p>
              <select
                className={`${field} w-full`}
                value={grouping}
                onChange={(e) => setGrouping(e.target.value as "question" | "topic")}
                aria-label="Paper style"
              >
                <option value="question">Question-wise (mixed, as generated)</option>
                <option value="topic">Topic-wise (grouped by chapter)</option>
              </select>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => generate()}
                className="flex-1 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground"
              >
                Generate selection
              </button>
              <button
                aria-label="New random selection"
                onClick={() => {
                  const s = Math.floor(Math.random() * 100000);
                  setSeed(s);
                  generate(s);
                }}
                className="rounded-md border border-input px-3 py-2 hover:bg-muted"
              >
                <Shuffle className="size-4" />
              </button>
            </div>
          </div>

          <div className="min-w-0 space-y-3">
            {picked === null ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {pool.length} questions match these settings. Pick chapters and generate.
              </p>
            ) : (
              <>
                {warnings.length > 0 && (
                  <div className="rounded-md border border-warning/50 bg-warning/10 p-3 text-xs" role="alert">
                    <p className="mb-1 flex items-center gap-1 font-semibold">
                      <AlertTriangle className="size-4" /> Not enough questions for this request
                    </p>
                    {warnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                    <p className="mt-1">
                      Available difficulty mix: Easy {availableDiff["Easy"]}, Medium {availableDiff["Medium"]}, Hard{" "}
                      {availableDiff["Hard"]}, HOTS {availableDiff["HOTS"]}.
                    </p>
                    <label className="mt-2 flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={acceptedShortfall}
                        onChange={(e) => setAcceptedShortfall(e.target.checked)}
                      />{" "}
                      Accept the shorter selection
                    </label>
                  </div>
                )}
                <table className="w-full text-xs" data-testid="chapter-summary">
                  <thead className="text-left text-muted-foreground">
                    <tr>
                      <th>Chapter</th>
                      <th className="text-right">Available</th>
                      <th className="text-right">Selected</th>
                      <th className="text-right">Marks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.map((s) => (
                      <tr key={s.c} className="border-t border-border">
                        <td>{s.c}</td>
                        <td className="text-right">{s.avail}</td>
                        <td className="text-right">{s.sel}</td>
                        <td className="text-right">{s.marks}</td>
                      </tr>
                    ))}
                    <tr className="border-t border-border font-semibold">
                      <td>Total</td>
                      <td className="text-right">{pool.length}</td>
                      <td className="text-right">{picked.length}</td>
                      <td className="text-right">
                        {pickedMarks} / {totalWanted}
                      </td>
                    </tr>
                  </tbody>
                </table>
                <ol className="space-y-2">
                  {picked.map((q, i) => (
                    <li key={q.id} className="rounded-md border border-border p-2">
                      {grouping === "topic" && q.chapter !== picked[i - 1]?.chapter && (
                        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-primary">
                          {q.chapter}
                        </p>
                      )}
                      <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                        <strong>{i + 1}.</strong>
                        <span className="rounded-full bg-primary/10 px-2 text-primary">{q.marks}m</span>
                        <span className="rounded-full border border-border bg-card px-2 text-foreground">
                          {formatQuestionTypeLabel(q)}
                        </span>
                        <span className="rounded-full bg-muted px-2">{q.difficulty}</span>
                        <span className="text-muted-foreground">{q.chapter}</span>
                        <span className="ml-auto flex gap-1">
                          <button
                            aria-label="Move up"
                            onClick={() => move(i, -1)}
                            className="rounded p-1 hover:bg-muted"
                          >
                            <ArrowUp className="size-3.5" />
                          </button>
                          <button
                            aria-label="Move down"
                            onClick={() => move(i, 1)}
                            className="rounded p-1 hover:bg-muted"
                          >
                            <ArrowDown className="size-3.5" />
                          </button>
                          <button
                            aria-label="Replace"
                            onClick={() => replace(i)}
                            className="rounded p-1 hover:bg-muted"
                          >
                            <RefreshCw className="size-3.5" />
                          </button>
                          <button
                            aria-label="Remove"
                            onClick={() => setPicked(picked.filter((_, j) => j !== i))}
                            className="rounded p-1 hover:bg-muted"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        </span>
                      </div>
                      <MathText className="text-sm">{q.content}</MathText>
                    </li>
                  ))}
                </ol>
                <select
                  className={`${field} w-full`}
                  value=""
                  onChange={(e) => addManual(e.target.value)}
                  aria-label="Add a question manually"
                >
                  <option value="">+ Add a question manually…</option>
                  {pool
                    .filter((q) => !picked.some((p) => p.id === q.id))
                    .slice(0, 300)
                    .map((q) => (
                      <option key={q.id} value={q.id}>
                        [{q.marks}m · {q.chapter}] {q.content.slice(0, 90)}
                      </option>
                    ))}
                </select>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3 border-t border-border px-5 py-3 text-sm">
          <span className="text-muted-foreground">
            {picked ? `${picked.length} questions · ${pickedMarks} marks` : ""}
          </span>
          <div className="ml-auto flex gap-2">
            <button onClick={onClose} className="rounded-md border border-input px-4 py-2">
              Cancel
            </button>
            <button
              disabled={!picked?.length || (warnings.length > 0 && !acceptedShortfall)}
              onClick={transfer}
              className="rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
            >
              Add to Paper Designer
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
