import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ScanLine } from "lucide-react";
import { matchesBoardFilter, matchesSubjectFilter, needsFigureImage } from "@/lib/qbank";
import { useQuestions } from "@/lib/store";
import { chaptersFor, classList, matchesClassFilter, useCustomChapters } from "@/lib/syllabus";
import { boardList, BOARDS, CLASS_LEVELS, subjectList, SUBJECTS } from "@/lib/types";

const selectClass = "rounded-md border border-input bg-background px-2.5 py-1.5 text-sm text-foreground";

export function BankInsightsPanel() {
  const bank = useQuestions();
  const customChapters = useCustomChapters();

  const defaultScope = useMemo(() => {
    const counts = new Map<string, number>();
    for (const q of bank) {
      const bs = boardList(q.board);
      const cs = classList(q.classLevel);
      const ss = subjectList(q.subject);
      for (const b of bs.length ? bs : ["CBSE"]) {
        for (const c of cs.length ? cs : ["Class 10"]) {
          for (const s of ss.length ? ss : ["Mathematics"]) {
            const k = `${b}|||${c}|||${s}`;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
        }
      }
    }
    let bestKey = "CBSE|||Class 10|||Mathematics";
    let bestCount = -1;
    for (const [k, n] of counts) {
      if (n > bestCount) {
        bestCount = n;
        bestKey = k;
      }
    }
    const [b, c, s] = bestKey.split("|||");
    return { board: b || "CBSE", classLevel: c || "Class 10", subject: s || "Mathematics" };
  }, [bank]);

  const [board, setBoard] = useState<string>(defaultScope.board);
  const [classLevel, setClassLevel] = useState<string>(defaultScope.classLevel);
  const [subject, setSubject] = useState<string>(defaultScope.subject);

  const scoped = useMemo(
    () =>
      bank.filter(
        (q) =>
          matchesBoardFilter(q.board, board) &&
          (!classLevel || matchesClassFilter(q.classLevel, classLevel)) &&
          (!subject || matchesSubjectFilter(q.subject, subject)),
      ),
    [bank, board, classLevel, subject],
  );

  const summary = useMemo(() => {
    let solved = 0;
    let missingDiagrams = 0;
    let easy = 0;
    let medium = 0;
    let hard = 0;
    let hots = 0;

    for (const q of scoped) {
      if (q.solution?.trim() || q.answer?.trim()) solved += 1;
      if (needsFigureImage(q)) missingDiagrams += 1;
      if (q.difficulty === "Easy") easy += 1;
      else if (q.difficulty === "Hard") hard += 1;
      else if (q.difficulty === "HOTS") hots += 1;
      else medium += 1;
    }

    const syllabus = chaptersFor(board, classLevel, subject, customChapters);
    const byChapter = new Map<
      string,
      { name: string; total: number; easy: number; medium: number; hard: number; hots: number; unsolved: number; missingFigs: number }
    >();

    for (const ch of syllabus) {
      byChapter.set(ch.name, { name: ch.name, total: 0, easy: 0, medium: 0, hard: 0, hots: 0, unsolved: 0, missingFigs: 0 });
    }
    for (const q of scoped) {
      const name = q.chapter || "Uncategorized";
      const cur = byChapter.get(name) ?? {
        name,
        total: 0,
        easy: 0,
        medium: 0,
        hard: 0,
        hots: 0,
        unsolved: 0,
        missingFigs: 0,
      };
      cur.total += 1;
      if (q.difficulty === "Easy") cur.easy += 1;
      else if (q.difficulty === "Hard") cur.hard += 1;
      else if (q.difficulty === "HOTS") cur.hots += 1;
      else cur.medium += 1;
      if (!q.solution?.trim() && !q.answer?.trim()) cur.unsolved += 1;
      if (needsFigureImage(q)) cur.missingFigs += 1;
      byChapter.set(name, cur);
    }

    const rows = Array.from(byChapter.values());
    const maxCount = Math.max(1, ...rows.map((r) => r.total));
    const coveredChapters = rows.filter((r) => r.total > 0).length;
    const weakChapters = rows.filter((r) => r.total < 5);

    return {
      solved,
      solvedPct: scoped.length ? Math.round((solved / scoped.length) * 100) : 0,
      missingDiagrams,
      easy,
      medium,
      hard,
      hots,
      rows,
      maxCount,
      coveredChapters,
      totalChapters: rows.length,
      weakChapters,
    };
  }, [scoped, board, classLevel, subject, customChapters]);

  const pct = (n: number) => (scoped.length ? Math.round((n / scoped.length) * 100) : 0);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Question Bank Insights</h2>
            <p className="text-xs text-muted-foreground">
              Audit chapter depth, solution completeness, and missing figures before exam season.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Insights board" className={selectClass} value={board} onChange={(e) => setBoard(e.target.value)}>
              {BOARDS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select aria-label="Insights class" className={selectClass} value={classLevel} onChange={(e) => setClassLevel(e.target.value)}>
              {CLASS_LEVELS.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select aria-label="Insights subject" className={selectClass} value={subject} onChange={(e) => setSubject(e.target.value)}>
              {SUBJECTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Questions in scope</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{scoped.length}</div>
            <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">of {bank.length} total in bank</div>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Answers / solutions</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{summary.solvedPct}%</div>
            <div className="mt-0.5 text-[11px] tabular-nums text-muted-foreground">
              {summary.solved} / {scoped.length} keyed
            </div>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Syllabus coverage</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">
              {summary.coveredChapters} / {summary.totalChapters}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">chapters with questions</div>
          </div>
          <div className="rounded-lg border border-border bg-background/60 p-3.5">
            <div className="text-[11px] font-medium text-muted-foreground">Pending figures</div>
            <div
              className={`mt-1 text-2xl font-bold tabular-nums ${
                summary.missingDiagrams > 0 ? "text-amber-700 dark:text-amber-400" : "text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {summary.missingDiagrams}
            </div>
            <div className="mt-0.5 text-[11px] text-muted-foreground">
              {summary.missingDiagrams === 0 ? "All diagrams ready" : "need diagram draw"}
            </div>
          </div>
        </div>

        {scoped.length > 0 && (
          <div className="mt-4 rounded-lg border border-border/80 bg-muted/25 p-3.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground">Difficulty distribution</span>
              <span className="tabular-nums text-muted-foreground">
                Easy {summary.easy} ({pct(summary.easy)}%) · Medium {summary.medium} ({pct(summary.medium)}%) · Hard{" "}
                {summary.hard} ({pct(summary.hard)}%) · HOTS {summary.hots} ({pct(summary.hots)}%)
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-secondary">
              {summary.easy > 0 && <div className="h-full bg-emerald-600" style={{ width: `${pct(summary.easy)}%` }} />}
              {summary.medium > 0 && <div className="h-full bg-amber-500" style={{ width: `${pct(summary.medium)}%` }} />}
              {summary.hard > 0 && <div className="h-full bg-rose-600" style={{ width: `${pct(summary.hard)}%` }} />}
              {summary.hots > 0 && <div className="h-full bg-violet-600" style={{ width: `${pct(summary.hots)}%` }} />}
            </div>
          </div>
        )}
      </div>

      {summary.weakChapters.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-sm">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-400" />
            <div>
              <span className="font-semibold text-foreground">
                {summary.weakChapters.length} chapter{summary.weakChapters.length === 1 ? "" : "s"} have fewer than 5 questions
              </span>
              <p className="text-xs text-muted-foreground">
                {summary.weakChapters
                  .slice(0, 4)
                  .map((c) => `${c.name} (${c.total})`)
                  .join(" · ")}
                {summary.weakChapters.length > 4 ? ` + ${summary.weakChapters.length - 4} more` : ""}
              </p>
            </div>
          </div>
          <Link
            to="/ingest"
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
          >
            <ScanLine className="size-3.5" /> Ingest questions
          </Link>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5 shadow-paper">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-base font-bold">Chapter Coverage ({board} · {classLevel} · {subject})</h3>
          <span className="text-xs tabular-nums text-muted-foreground">{summary.rows.length} chapters</span>
        </div>

        {summary.rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No syllabus chapters configured for this selection yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="pb-2 pr-3 font-semibold">Chapter</th>
                  <th className="w-40 pb-2 pr-3 font-semibold">Depth</th>
                  <th className="pb-2 pr-3 font-semibold">E / M / H / HOTS</th>
                  <th className="pb-2 pr-3 font-semibold">Unsolved</th>
                  <th className="pb-2 text-right font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {summary.rows.map((r) => {
                  const barPct = Math.round((r.total / summary.maxCount) * 100);
                  const status = r.total === 0 ? "Empty" : r.total < 5 ? "Low" : "Ready";
                  return (
                    <tr key={r.name} className="hover:bg-muted/25">
                      <td className="py-2.5 pr-3 font-medium text-foreground">
                        <div>{r.name}</div>
                        {r.missingFigs > 0 && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-400">
                            {r.missingFigs} figure{r.missingFigs === 1 ? "" : "s"} pending
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-2">
                          <span className="w-7 text-right text-xs font-semibold tabular-nums">{r.total}</span>
                          <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
                            <div
                              className={`h-full rounded-full ${
                                r.total === 0 ? "bg-muted-foreground/30" : r.total < 5 ? "bg-amber-500" : "bg-primary"
                              }`}
                              style={{ width: `${r.total === 0 ? 0 : Math.max(8, barPct)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs tabular-nums text-muted-foreground">
                        {r.easy} / {r.medium} / {r.hard} / {r.hots}
                      </td>
                      <td className="py-2.5 pr-3 text-xs tabular-nums text-muted-foreground">
                        {r.unsolved > 0 ? r.unsolved : "—"}
                      </td>
                      <td className="py-2.5 text-right text-xs font-medium">
                        {status === "Ready" ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="size-3.5" /> Ready
                          </span>
                        ) : status === "Low" ? (
                          <span className="text-amber-700 dark:text-amber-400">Low</span>
                        ) : (
                          <span className="text-muted-foreground">Empty</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
