<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Store question typography and percentage-based text-box geometry per slide using the shared slide-layout module; preview, presentation, print and PowerPoint reuse these values so layout changes survive saving and export.
- Chapter lists come from src/lib/syllabus.ts (built-in syllabus + per-school `syllabus_chapters` overrides); questions store `chapter_key` so filters, import mapping and auto-select share one source of truth.
- MCQ option labels are formatted through qbank.formatMcqOption in all views and exports, so legacy raw and labelled options both render once.
- Board/exam categories are shared from types.BOARDS; preserve source metadata on imports and save the selected exam in PaperConfig, deriving legacy saved-paper exams from referenced questions.
- Question-bank rules (duplicate key, auto-selection, difficulty split) live as pure functions in src/lib/qbank.ts and are covered by src/lib/qbank.test.ts — keep UI code calling them rather than reimplementing.
- Named saved papers live in the `saved_papers` table for school users and localStorage key `examforge.papers.v1` for guests; both store full `config` and `sections` JSON so formats survive load — extend both paths together when `PaperConfig` gains fields.
- Resolve saved-paper writes through paper-save-target using only the active ID, never the title; invalidate queued writes on draft switches so same-title drafts and late saves cannot overwrite another paper.
- Keep worksheet display choices in `PaperConfig` and apply them consistently in preview, print and export so saved-paper appearance remains reproducible.
- School membership has a `status` (pending/active/rejected); `is_school_member`/`is_school_admin` only count active rows, and signed-in users without an active membership see `JoinSchoolGate` from AppShell — keep every join path (Google, email, code) going through that one post-login screen because OAuth sign-up cannot carry app data.
- Telegram ingest: /api/public/telegram/webhook (secret-token verified) maps chats to schools via telegram_links + schools.telegram_code and calls the user's own Gemini key, so Telegram imports use no Lovable AI credits.
- Validate Telegram extraction counts and completion in the shared telegram-extraction module before inserting questions; use qbank's MCQ matcher for both import normalization and answer highlighting so legacy text answers remain usable.
- Word export is built in src/lib/export-docx.server.ts (pure, unit-tested) as a borderless 3-column grid with a board-style meta box; the server function only validates and delegates, so layout can be tested without the server-fn transform.
- Designer "AI Solve"/"Solve missing" and Telegram solutions use the school's Gemini key (gemini-solve.server.ts), not Lovable AI, so solving costs no Lovable credits.
- Telegram files are collected durably with chat-locked queue/claim functions and processed only after explicit upload confirmation; this prevents concurrent album deliveries or webhook retries from replacing pages or starting duplicate imports. Shared upload limits live in telegram-upload.ts and are enforced again on downloaded bytes.

- Keep remote assistant tools read-only in src/lib/mcp with verified OAuth caller-scoped clients and explicit active-school/subject/owner checks; this preserves school permissions without widening RLS.
- Canonicalize login return paths through oauth-return-path and preserve them through every login method so assistant consent survives sign-in.
- Register browser tools only in their owning screen and wrap execution in webmcp-telemetry; this keeps results scoped to visible content.

- Use qbank.dupKey for destructive deduplication, import skipping and paper selection; include options and classification metadata, and freshly check every saved-paper page plus the current draft before duplicate cleanup so distinct questions and referenced IDs survive.
- Teacher dashboard reads owner-filtered, paginated saved papers through the authenticated browser client and opens them via the designer's paper search parameter; this preserves full saved formats and existing RLS without duplicating paper loading.
- Keep dashboard billing unconnected until a payment provider and verified purchase records exist; this avoids inventing subscriptions or granting unverified paid access.
- Parent class eligibility uses syllabus.matchesClassFilter and matching database token normalization; both layers must recognize multi-class tags while retaining active-school, board and subject restrictions.
