import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { chapterTagKey, normalizeChapterTags } from "@/lib/qbank";
import { chaptersFor, useCustomChapters } from "@/lib/syllabus";
import { CLASS_LEVELS, SUBJECTS, type ChapterTag } from "@/lib/types";

interface ChapterTagsEditorProps {
  tags: readonly ChapterTag[];
  onChange: (next: ChapterTag[]) => void;
  defaultBoard?: string | undefined;
  defaultClass?: string | undefined;
  defaultSubject?: string | undefined;
  extraSubjects?: readonly string[] | undefined;
}

/**
 * Allows attaching/removing 1 or more cross-grade / cross-subject chapter mappings
 * (`chapter_tags`) with strict subject-isolated chapter dropdowns per selected (class, subject).
 */
export function ChapterTagsEditor({
  tags,
  onChange,
  defaultBoard = "CBSE",
  defaultClass = "Class 11",
  defaultSubject = "Mathematics",
  extraSubjects = [],
}: ChapterTagsEditorProps) {
  const custom = useCustomChapters();
  const [cls, setCls] = useState(defaultClass || "Class 11");
  const [sub, setSub] = useState(defaultSubject || "Mathematics");
  const [chapter, setChapter] = useState("");
  const [customChapter, setCustomChapter] = useState("");

  const subjectOptions = useMemo(
    () => Array.from(new Set([...SUBJECTS, ...extraSubjects, sub].filter(Boolean))),
    [extraSubjects, sub],
  );

  // Strict subject isolation: ONLY chapters belonging to the exact (cls, sub) pair appear here.
  const isolatedChapters = useMemo(
    () => chaptersFor(defaultBoard || "CBSE", cls, sub, custom),
    [defaultBoard, cls, sub, custom],
  );

  function addTag() {
    const chosenChapter = (chapter === "__custom__" ? customChapter : chapter).trim();
    if (!cls.trim() || !sub.trim() || !chosenChapter) return;
    const candidate: ChapterTag = {
      classLevel: cls.trim(),
      subject: sub.trim(),
      chapter: chosenChapter,
    };
    const next = normalizeChapterTags([...tags, candidate]);
    onChange(next);
    setChapter("");
    setCustomChapter("");
  }

  function removeTag(target: ChapterTag) {
    const key = chapterTagKey(target);
    onChange(tags.filter((t) => chapterTagKey(t) !== key));
  }

  return (
    <div className="space-y-2.5">
      {tags.length > 0 ? (
        <div className="divide-y divide-border rounded-md border border-border bg-background/60">
          {tags.map((tag) => (
            <div
              key={chapterTagKey(tag)}
              className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
            >
              <span className="min-w-0 truncate text-foreground">
                <span className="font-medium">{tag.classLevel}</span>
                <span className="mx-1.5 text-muted-foreground">·</span>
                <span>{tag.subject}</span>
                <span className="mx-1.5 text-muted-foreground">·</span>
                <span className="text-muted-foreground">{tag.chapter}</span>
              </span>
              <button
                type="button"
                onClick={() => removeTag(tag)}
                aria-label={`Remove ${tag.classLevel} ${tag.subject} ${tag.chapter}`}
                className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-destructive"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          No extra chapter tags yet. Add cross-class or cross-subject mappings below (e.g., tag a
          Class 11 Mathematics question also under Class 12 Mathematics or Class 11 Applied
          Mathematics).
        </p>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_160px_1fr_auto]">
        <select
          aria-label="Additional tag class"
          value={cls}
          onChange={(e) => {
            setCls(e.target.value);
            setChapter("");
            setCustomChapter("");
          }}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
        >
          {CLASS_LEVELS.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          aria-label="Additional tag subject"
          value={sub}
          onChange={(e) => {
            setSub(e.target.value);
            setChapter("");
            setCustomChapter("");
          }}
          className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
        >
          {subjectOptions.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        {isolatedChapters.length > 0 && chapter !== "__custom__" ? (
          <select
            aria-label="Additional tag chapter"
            value={chapter}
            onChange={(e) => setChapter(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring/40"
          >
            <option value="">Select chapter for {cls} {sub}…</option>
            {isolatedChapters.map((c) => (
              <option key={c.key} value={c.name}>
                {c.number}. {c.name}
              </option>
            ))}
            <option value="__custom__">+ Custom chapter name…</option>
          </select>
        ) : (
          <input
            aria-label="Additional tag custom chapter"
            value={chapter === "__custom__" ? customChapter : chapter}
            onChange={(e) =>
              chapter === "__custom__" ? setCustomChapter(e.target.value) : setChapter(e.target.value)
            }
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addTag();
              }
            }}
            placeholder={`Chapter for ${cls} ${sub}…`}
            className="h-8 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-2 focus:ring-ring/40"
          />
        )}

        <button
          type="button"
          onClick={addTag}
          disabled={!(chapter === "__custom__" ? customChapter : chapter).trim()}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-primary/40 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/15 disabled:opacity-50"
        >
          <Plus className="size-3.5" /> Add tag
        </button>
      </div>
    </div>
  );
}
