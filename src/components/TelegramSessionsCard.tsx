import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ConfirmDialog } from "./ConfirmDialog";
import { MathText } from "./MathText";
import { QuestionFigure } from "./QuestionFigure";
import { formatMcqOption } from "@/lib/qbank";
import { useSchool } from "@/lib/school";
import { setCloudSchool } from "@/lib/store";
import { chaptersFor, matchChapter, useCustomChapters } from "@/lib/syllabus";
import { BOARDS, CLASS_LEVELS, DIFFICULTIES, SUBJECTS, type Difficulty } from "@/lib/types";
import { SEMESTERS } from "@/lib/telegram-session";

interface TelegramSession {
  id: string;
  chat_id: number;
  telegram_username: string;
  status: string;
  input_text: string;
  file_id: string | null;
  course: string;
  class_level: string;
  subject: string;
  semester: string;
  import_batch: string;
  saved_count: number;
  skipped_count: number;
  error_message: string | null;
  created_at: string;
}

interface SessionQuestion {
  id: string;
  content: string;
  options: string[];
  chapter: string;
  marks: number;
  difficulty: Difficulty;
  board: string;
  class_level: string;
  subject: string;
  syllabus: string;
  answer: string | null;
  solution: string | null;
  diagram_data_url: string | null;
}

const inputCls = "w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-sm";

const STATUS_STYLE: Record<string, string> = {
  completed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  failed: "bg-destructive/15 text-destructive",
  processing: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  cancelled: "bg-muted text-muted-foreground",
};

export function TelegramSessionsCard({ schoolId }: { schoolId: string }) {
  const { user } = useSchool();
  const customChapters = useCustomChapters();
  const [sessions, setSessions] = useState<TelegramSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [questions, setQuestions] = useState<Record<string, SessionQuestion[]>>({});
  const [loadingQs, setLoadingQs] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{
    content: string;
    optionsText: string;
    chapter: string;
    marks: number;
    difficulty: Difficulty;
    board: string;
    class_level: string;
    subject: string;
    syllabus: string;
    answer: string;
    solution: string;
  } | null>(null);
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [metaDraft, setMetaDraft] = useState<{ course: string; class_level: string; subject: string; semester: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<
    | { kind: "question"; session: TelegramSession; qId: string }
    | { kind: "session"; session: TelegramSession; deleteQuestionsToo: boolean }
    | null
  >(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("telegram_sessions" as never)
      .select("id, chat_id, telegram_username, status, input_text, file_id, course, class_level, subject, semester, import_batch, saved_count, skipped_count, error_message, created_at")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false })
      .limit(50);
    setLoading(false);
    if (error) {
      // Migration 0009 may not be applied yet; fail quietly rather than blocking the page.
      setSessions([]);
      return;
    }
    setSessions((data ?? []) as unknown as TelegramSession[]);
  }, [schoolId]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const loadQuestionsFor = useCallback(async (session: TelegramSession) => {
    if (!session.import_batch) {
      setQuestions((prev) => ({ ...prev, [session.id]: [] }));
      return;
    }
    setLoadingQs(session.id);
    const { data, error } = await supabase
      .from("questions")
      .select("id, content, options, chapter, marks, difficulty, board, class_level, subject, syllabus, answer, solution, diagram_data_url")
      .eq("school_id", schoolId)
      .eq("import_batch", session.import_batch)
      .order("created_at", { ascending: true });
    setLoadingQs(null);
    if (error) {
      toast.error(error.message);
      return;
    }
    const rows = ((data ?? []) as unknown as SessionQuestion[]).map((r) => ({
      ...r,
      options: Array.isArray(r.options) ? r.options : [],
    }));
    setQuestions((prev) => ({ ...prev, [session.id]: rows }));
  }, [schoolId]);

  function toggle(session: TelegramSession) {
    if (openId === session.id) {
      setOpenId(null);
      setEditingId(null);
      setEditingMetaId(null);
      return;
    }
    setOpenId(session.id);
    setEditingId(null);
    setEditingMetaId(null);
    void loadQuestionsFor(session);
  }

  function startEdit(q: SessionQuestion) {
    setEditingId(q.id);
    setDraft({
      content: q.content,
      optionsText: q.options.join("\n"),
      chapter: q.chapter,
      marks: q.marks,
      difficulty: q.difficulty,
      board: q.board,
      class_level: q.class_level,
      subject: q.subject,
      syllabus: q.syllabus,
      answer: q.answer ?? "",
      solution: q.solution ?? "",
    });
  }

  async function saveQuestion(session: TelegramSession, qId: string) {
    if (!draft) return;
    setSaving(true);
    const options = draft.optionsText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const chapterName = draft.chapter.trim();
    const matchedChapter = matchChapter(
      chapterName,
      null,
      chaptersFor(draft.board.trim(), draft.class_level.trim(), draft.subject.trim(), customChapters),
    );
    const patch = {
      content: draft.content.trim(),
      options,
      chapter: matchedChapter?.name ?? chapterName,
      chapter_key: matchedChapter?.key ?? "",
      marks: Math.max(1, Math.round(Number(draft.marks) || 1)),
      difficulty: draft.difficulty,
      board: draft.board.trim(),
      class_level: draft.class_level.trim(),
      subject: draft.subject.trim(),
      syllabus: draft.syllabus.trim(),
      answer: draft.answer.trim() || null,
      solution: draft.solution.trim() || null,
    };
    const { error } = await supabase.from("questions").update(patch as never).eq("id", qId);
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Question updated");
    setEditingId(null);
    setDraft(null);
    await loadQuestionsFor(session);
    void setCloudSchool(schoolId, user?.id, true);
  }

  async function executeDeleteQuestion(session: TelegramSession, qId: string) {
    const { error } = await supabase.from("questions").delete().eq("id", qId);
    if (error) {
      toast.error(error.message);
      return;
    }
    const nextList = (questions[session.id] ?? []).filter((q) => q.id !== qId);
    setQuestions((prev) => ({ ...prev, [session.id]: nextList }));
    await supabase
      .from("telegram_sessions" as never)
      .update({ saved_count: nextList.length } as never)
      .eq("id", session.id);
    setSessions((prev) => prev.map((s) => (s.id === session.id ? { ...s, saved_count: nextList.length } : s)));
    toast.success("Question deleted");
    void setCloudSchool(schoolId, user?.id, true);
  }

  async function saveSessionMeta(session: TelegramSession) {
    if (!metaDraft) return;
    setSaving(true);
    const { error: sessErr } = await supabase
      .from("telegram_sessions" as never)
      .update({
        course: metaDraft.course,
        class_level: metaDraft.class_level,
        subject: metaDraft.subject,
        semester: metaDraft.semester,
      } as never)
      .eq("id", session.id);
    if (sessErr) {
      setSaving(false);
      toast.error(sessErr.message);
      return;
    }
    if (session.import_batch) {
      const tags = metaDraft.semester ? ["telegram", metaDraft.semester] : ["telegram"];
      const { error: qErr } = await supabase
        .from("questions")
        .update({
          board: metaDraft.course,
          class_level: metaDraft.class_level,
          subject: metaDraft.subject,
          syllabus: metaDraft.semester,
          tags,
        } as never)
        .eq("school_id", schoolId)
        .eq("import_batch", session.import_batch);
      if (qErr) {
        setSaving(false);
        toast.error(qErr.message);
        return;
      }
    }
    setSaving(false);
    toast.success("Session and all its questions updated");
    setEditingMetaId(null);
    setMetaDraft(null);
    await loadSessions();
    await loadQuestionsFor(session);
    void setCloudSchool(schoolId, user?.id, true);
  }

  async function executeDeleteSession(session: TelegramSession, deleteQuestionsToo: boolean) {
    if (deleteQuestionsToo && session.import_batch) {
      const { error: qErr } = await supabase
        .from("questions")
        .delete()
        .eq("school_id", schoolId)
        .eq("import_batch", session.import_batch);
      if (qErr) {
        toast.error(qErr.message);
        return;
      }
    }
    const { error } = await supabase.from("telegram_sessions" as never).delete().eq("id", session.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(deleteQuestionsToo ? "Session and its questions deleted" : "Session log removed");
    if (openId === session.id) setOpenId(null);
    await loadSessions();
    if (deleteQuestionsToo) void setCloudSchool(schoolId, user?.id, true);
  }

  return (
    <div className="rounded-lg border border-border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold">Telegram sessions ({sessions.length})</h2>
          <p className="text-xs text-muted-foreground">
            Every Telegram solve session is recorded here. Review, edit, or delete questions if not needed.
          </p>
        </div>
        <button
          onClick={() => void loadSessions()}
          className="rounded-md border border-input px-2.5 py-1 text-xs hover:bg-muted"
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="mt-3 text-sm text-muted-foreground">Loading sessions…</p>
      ) : sessions.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No Telegram sessions recorded yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-border">
          {sessions.map((s) => {
            const isOpen = openId === s.id;
            const list = questions[s.id] ?? [];
            const metaSummary = [s.course, s.class_level, s.subject, s.semester].filter(Boolean).join(" · ") || "Pending selection";
            return (
              <li key={s.id} className="py-3">
                <button
                  onClick={() => toggle(s)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 text-left text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{metaSummary}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS_STYLE[s.status] ?? "bg-muted text-muted-foreground"}`}
                      >
                        {s.status.replace(/_/g, " ")}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-muted-foreground">
                      {s.telegram_username ? `@${s.telegram_username}` : `Chat ${s.chat_id}`} ·{" "}
                      {new Date(s.created_at).toLocaleString()} · {s.saved_count} saved
                      {s.skipped_count ? `, ${s.skipped_count} skipped` : ""}
                      {s.file_id ? " · 📎 attachment" : ""}
                    </p>
                    {s.input_text && (
                      <p className="mt-0.5 truncate text-xs text-muted-foreground/80">“{s.input_text}”</p>
                    )}
                    {s.error_message && <p className="mt-0.5 text-xs text-destructive">{s.error_message}</p>}
                  </div>
                  <span className="text-xs font-medium text-primary">{isOpen ? "Hide ▲" : "Review ▼"}</span>
                </button>

                {isOpen && (
                  <div className="mt-3 space-y-3 rounded-md border border-border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() => {
                            if (editingMetaId === s.id) {
                              setEditingMetaId(null);
                              setMetaDraft(null);
                            } else {
                              setEditingMetaId(s.id);
                              setMetaDraft({
                                course: s.course || "CBSE",
                                class_level: s.class_level || "Class 10",
                                subject: s.subject || "Mathematics",
                                semester: s.semester || "",
                              });
                            }
                          }}
                          className="rounded-md border border-input bg-background px-2.5 py-1 text-xs hover:bg-muted"
                        >
                          {editingMetaId === s.id ? "Close metadata edit" : "Edit course / class / subject / semester"}
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {s.saved_count > 0 && (
                          <button
                            onClick={() => setPendingConfirm({ kind: "session", session: s, deleteQuestionsToo: true })}
                            className="rounded-md border border-destructive/40 px-2.5 py-1 text-xs text-destructive hover:bg-destructive/10"
                          >
                            Delete session &amp; all questions
                          </button>
                        )}
                        <button
                          onClick={() => setPendingConfirm({ kind: "session", session: s, deleteQuestionsToo: false })}
                          className="rounded-md border border-input px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted"
                        >
                          Remove log
                        </button>
                      </div>
                    </div>

                    {editingMetaId === s.id && metaDraft && (
                      <div className="grid gap-2 rounded-md border border-border bg-background p-3 sm:grid-cols-2">
                        <label className="text-xs">
                          Course / Board
                          <select
                            className={`${inputCls} mt-1`}
                            value={metaDraft.course}
                            onChange={(e) => setMetaDraft({ ...metaDraft, course: e.target.value })}
                          >
                            {BOARDS.map((b) => (
                              <option key={b}>{b}</option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs">
                          Class
                          <select
                            className={`${inputCls} mt-1`}
                            value={metaDraft.class_level}
                            onChange={(e) => setMetaDraft({ ...metaDraft, class_level: e.target.value })}
                          >
                            {CLASS_LEVELS.map((c) => (
                              <option key={c}>{c}</option>
                            ))}
                          </select>
                        </label>
                        <label className="text-xs">
                          Subject
                          <select
                            className={`${inputCls} mt-1`}
                            value={metaDraft.subject}
                            onChange={(e) => setMetaDraft({ ...metaDraft, subject: e.target.value })}
                          >
                            {SUBJECTS.map((sub) => (
                              <option key={sub}>{sub}</option>
                            ))}
                          </select>
                        </label>
                        {metaDraft.course.toUpperCase() === "JEE" && (
                          <label className="text-xs">
                            JEE Session
                            <input
                              className={`${inputCls} mt-1`}
                              list="tg-semesters"
                              value={metaDraft.semester}
                              placeholder="e.g. Session 1"
                              onChange={(e) => setMetaDraft({ ...metaDraft, semester: e.target.value })}
                            />
                            <datalist id="tg-semesters">
                              {SEMESTERS.filter((x) => x !== "Skip").map((sem) => (
                                <option key={sem} value={sem} />
                              ))}
                            </datalist>
                          </label>
                        )}
                        <div className="flex gap-2 sm:col-span-2">
                          <button
                            disabled={saving}
                            onClick={() => void saveSessionMeta(s)}
                            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
                          >
                            {saving ? "Saving…" : "Apply to session & questions"}
                          </button>
                          <button
                            onClick={() => {
                              setEditingMetaId(null);
                              setMetaDraft(null);
                            }}
                            className="rounded-md border border-input px-3 py-1.5 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {loadingQs === s.id ? (
                      <p className="text-xs text-muted-foreground">Loading questions…</p>
                    ) : list.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No questions currently stored for this session.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {list.map((q, idx) => {
                          const isEditing = editingId === q.id && draft !== null;
                          return (
                            <div key={q.id} className="rounded-md border border-border bg-background p-3 text-sm">
                              {isEditing ? (
                                <div className="space-y-2">
                                  <div className="grid gap-2 sm:grid-cols-4">
                                    <input
                                      className={inputCls}
                                      value={draft.board}
                                      placeholder="Course"
                                      onChange={(e) => setDraft({ ...draft, board: e.target.value })}
                                    />
                                    <input
                                      className={inputCls}
                                      value={draft.class_level}
                                      placeholder="Class"
                                      onChange={(e) => setDraft({ ...draft, class_level: e.target.value })}
                                    />
                                    <input
                                      className={inputCls}
                                      value={draft.subject}
                                      placeholder="Subject"
                                      onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                                    />
                                    <input
                                      className={inputCls}
                                      value={draft.syllabus}
                                      placeholder="Semester"
                                      onChange={(e) => setDraft({ ...draft, syllabus: e.target.value })}
                                    />
                                  </div>
                                  <div className="grid gap-2 sm:grid-cols-3">
                                    <input
                                      className={inputCls}
                                      value={draft.chapter}
                                      placeholder="Chapter"
                                      onChange={(e) => setDraft({ ...draft, chapter: e.target.value })}
                                    />
                                    <input
                                      type="number"
                                      min={1}
                                      className={inputCls}
                                      value={draft.marks}
                                      onChange={(e) => setDraft({ ...draft, marks: Number(e.target.value) })}
                                    />
                                    <select
                                      className={inputCls}
                                      value={draft.difficulty}
                                      onChange={(e) => setDraft({ ...draft, difficulty: e.target.value as Difficulty })}
                                    >
                                      {DIFFICULTIES.map((d) => (
                                        <option key={d}>{d}</option>
                                      ))}
                                    </select>
                                  </div>
                                  <label className="block text-xs">
                                    Question
                                    <textarea
                                      rows={3}
                                      className={`${inputCls} mt-1`}
                                      value={draft.content}
                                      onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                                    />
                                  </label>
                                  <label className="block text-xs">
                                    MCQ Options (one per line, leave blank if not MCQ)
                                    <textarea
                                      rows={3}
                                      className={`${inputCls} mt-1`}
                                      value={draft.optionsText}
                                      onChange={(e) => setDraft({ ...draft, optionsText: e.target.value })}
                                    />
                                  </label>
                                  <label className="block text-xs">
                                    Answer
                                    <input
                                      className={`${inputCls} mt-1`}
                                      value={draft.answer}
                                      onChange={(e) => setDraft({ ...draft, answer: e.target.value })}
                                    />
                                  </label>
                                  <label className="block text-xs">
                                    Solution
                                    <textarea
                                      rows={4}
                                      className={`${inputCls} mt-1`}
                                      value={draft.solution}
                                      onChange={(e) => setDraft({ ...draft, solution: e.target.value })}
                                    />
                                  </label>
                                  <div className="flex gap-2">
                                    <button
                                      disabled={saving}
                                      onClick={() => void saveQuestion(s, q.id)}
                                      className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
                                    >
                                      {saving ? "Saving…" : "Save changes"}
                                    </button>
                                    <button
                                      onClick={() => {
                                        setEditingId(null);
                                        setDraft(null);
                                      }}
                                      className="rounded-md border border-input px-3 py-1.5 text-xs"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="text-xs text-muted-foreground">
                                      <span className="font-semibold text-foreground">Q{idx + 1}.</span> {q.board} ·{" "}
                                      {q.class_level} · {q.subject}
                                      {q.syllabus ? ` · ${q.syllabus}` : ""}
                                      {q.chapter ? ` · ${q.chapter}` : ""} · {q.marks}m · {q.difficulty}
                                    </div>
                                    <div className="flex gap-2 text-xs">
                                      <button
                                        onClick={() => startEdit(q)}
                                        className="font-medium text-primary hover:underline"
                                      >
                                        Modify
                                      </button>
                                      <button
                                        onClick={() => setPendingConfirm({ kind: "question", session: s, qId: q.id })}
                                        className="text-destructive hover:underline"
                                      >
                                        Delete
                                      </button>
                                    </div>
                                  </div>
                                  <div className="mt-1.5">
                                    <MathText>{q.content}</MathText>
                                  </div>
                                  {q.options.length > 0 && (
                                    <div className="mt-1.5 grid gap-1 pl-3 text-xs sm:grid-cols-2">
                                      {q.options.map((opt, i) => (
                                        <MathText key={i}>{formatMcqOption(opt, i)}</MathText>
                                      ))}
                                    </div>
                                  )}
                                  {q.diagram_data_url && (
                                    <QuestionFigure
                                      diagramDataUrl={q.diagram_data_url}
                                      alt="Diagram"
                                      className="mt-2 max-h-36 rounded border border-border bg-white object-contain p-1"
                                    />
                                  )}
                                  {(q.answer || q.solution) && (
                                    <div className="mt-2 rounded bg-muted/40 p-2 text-xs">
                                      {q.answer && (
                                        <p className="font-semibold">
                                          Answer: <span className="font-normal">{q.answer}</span>
                                        </p>
                                      )}
                                      {q.solution && (
                                        <div className="mt-1">
                                          <p className="font-semibold">Solution:</p>
                                          <MathText>{q.solution}</MathText>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ConfirmDialog
        open={pendingConfirm !== null}
        title={
          pendingConfirm?.kind === "question"
            ? "Delete question?"
            : pendingConfirm?.deleteQuestionsToo
              ? "Delete session and questions?"
              : "Remove session log?"
        }
        description={
          pendingConfirm?.kind === "question"
            ? "Delete this question from the school bank?"
            : pendingConfirm?.kind === "session"
              ? pendingConfirm.deleteQuestionsToo
                ? `Delete this session AND all ${pendingConfirm.session.saved_count} questions saved by it?`
                : "Remove this session log entry (questions will remain in the bank)?"
              : undefined
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          const target = pendingConfirm;
          setPendingConfirm(null);
          if (!target) return;
          if (target.kind === "question") void executeDeleteQuestion(target.session, target.qId);
          else void executeDeleteSession(target.session, target.deleteQuestionsToo);
        }}
        onCancel={() => setPendingConfirm(null)}
      />
    </div>
  );
}
