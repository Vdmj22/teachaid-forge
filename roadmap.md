# Roadmap

- [ ] Verify and fix same-title new-paper overwrites in school and guest saves, including draft switches during pending autosave.

- [x] Verify reported missing parent/logo fields against the live schema; all six fields and logo read/write grants already exist, so the finding is stale.
- [x] Fix parent multi-class eligibility in both the practice filter and database access check, with regression verification.

- [x] Add teacher login dashboard, owner-only saved-paper counts and open actions, and honest unconnected subscription/purchase sections; 11 tests pass, signed-in owner dashboard shows 29 papers, saved paper opens with 29 questions, mobile has no horizontal overflow.
- [x] Apply missing parent assigned-question read permission and favorites schema; confirmed policy and table exist, preview build passes. Parent-account browser flow was not exercised.

- [x] Enable protected assistant access, consent/login return handling, read-only school tools and visible-page browser tools; manifest generated, 83 tests pass, anonymous MCP blocked, consent UI approve/deny/error paths tested with provider fixtures.
- [ ] Verify hosted OAuth consent → assistant tool calls after republishing. Blocked: managed OAuth rejects localhost as an unauthorized request origin; current published revision does not contain the new consent page.

- [x] Add Telegram multi-image batches with explicit confirmation and verify upload limits; concurrent database queue checks and two-page import test pass.
- [x] Explain practical PDF size and accuracy guidance without promising a guaranteed page count.

- [x] Add CUET across uploads, imports, bank/paper/slide filters; retain source metadata.
- [x] Fix MCQ option labels consistently in preview and exports.
- [x] Add saved-paper Board/Exam, Class, Subject, creator and search filters; verified on 40 real saved papers.
- [ ] Verify a new real CUET upload through Telegram and PDF extraction. Blocked: no CUET source document was supplied in this request.

- [x] Fix Telegram full-document extraction with incomplete-output detection; 33-question handling tests pass.
- [x] Restore MCQ answer highlighting for both letter and option-text answers; verified on real school questions.
- [ ] Verify the original 33-question PDF through Telegram. Blocked: original PDF was not attached here; teacher must resend it to the bot.

- [x] Add per-slide question font, size, alignment and position controls, including presentation and PowerPoint export.
- [x] Report the highest-traffic competitor pages for ExamForge Studio.
- [x] Replace the current Lovable AI extraction/solution path with a secure Gemini proxy using the user's key.
- [x] Add per-question diagram generation from `figureDescription` and save generated images in the question bank.
- [ ] Upload a real CBSE exam PDF and verify ingest → review → save → Sections A–E end to end. Blocked: Lovable AI credits need a top-up.
- [x] Diagram images via Lovable's built-in picture model (line-drawing fallback). Needs AI credits top-up to produce pictures.
- [x] School login: create/join by code or email invite, admin & teacher roles, shared cloud bank, import device questions.
- [x] Deleted-Gemini note kept for history: all AI runs on Lovable AI.
- [x] One-click slide deletion: per-slide, selected, and delete-all with confirmation.
- [x] Named saved papers: save/load/delete QP or worksheet with full header, instructions, watermark, section layout and year-tag setting; kept until deleted in the app (admin or author in a school bank, on-device for guests).
- [x] Lovable badge is hidden on printed/exported pages.
- [x] Auto-select offers question-wise or topic-wise (chapter-grouped) paper style.
- [x] Option to show each question's year tag on the paper preview, print, DOCX and Markdown export.
- [x] Question Bank upgrade: class/subject-aware chapters (syllabus master + school custom chapters), smart Markdown import with review/duplicates/summary, full filters with reset + pagination, Auto-Select Questions for Paper Designer.
- [x] Show every question with suspicious BR markup in the Question Bank.
- [x] Auto-fill paper subject and maximum marks from the questions in the paper.
- [x] Add worksheet print/export controls for section headings, marks and time visibility.
- [x] Separate Question paper / Answer key downloads (PDF + Word), auto class, board-style Word layout, AI solve in Designer, Telegram auto-solve
- [ ] Backfill remaining ~22 Telegram questions without solutions — blocked: Gemini free daily limit (use "Solve missing" tomorrow)

- [x] Fix same-stem MCQ duplicate checks across import, cleanup and paper selection; 65 tests pass and signed-in import → paper → exact-copy cleanup → saved-paper reload preserves both distinct MCQs.
