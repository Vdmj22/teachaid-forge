# ExamForge worksheet controls

## Build
- Add a Question Bank filter that finds every question containing raw HTML `<br>` markup in its question text or options, across all pages; test the detector.
- Auto-fill the paper subject and maximum marks from the questions currently in the worksheet, keeping these values in sync as questions are added or removed.
- Add saved paper settings to show or hide section headings, question/maximum marks, and allowed time. Apply the same settings to preview, print, Word, and Markdown output, and preserve them in saved papers.

## Technical details
- Keep BR detection as a pure helper in `src/lib/qbank.ts` with a unit test.
- Extend `PaperConfig` and defaults additively; use the shared config in Designer preview and export payloads. Ensure old saved papers fall back safely to defaults.
