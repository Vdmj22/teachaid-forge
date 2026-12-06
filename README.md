# ExamForge Studio

ExamForge Studio is a full-stack academic question bank, exam paper designer, and slide presentation workspace built for CBSE, ICSE, ISC, State Board, JEE, NEET, and CUET educators.

## Key Features

- **Bulk AI & Markdown Ingestion (`/ingest`)**: Extract structured questions from pasted text, PDFs, or images with LaTeX math (`$...$` / `$$...$$`), duplicate detection, and syllabus chapter mapping.
- **Question Bank (`/`)**: Search and filter by board/exam, class, subject, chapter, marks, difficulty, year, and source; edit questions, attach or generate diagrams, and batch-update metadata.
- **Exam Paper & Worksheet Designer (`/designer`)**: Assemble papers across customizable sections (A–E), auto-select balanced question sets, save named papers, print, and export board-style `.docx` files and answer keys.
- **Slide Deck & Presentation Mode (`/slides`)**: Turn papers into editable teaching slides with persisted text-box geometry, freehand ink annotations, and PowerPoint (`.pptx`) export.
- **School Accounts & Telegram Bot (`/school`)**: Multi-tenant school workspaces with role/subject permissions, member approval flow, custom syllabus chapters, and Telegram bot ingestion (`/api/public/telegram/webhook`).

## Tech Stack

- **Framework**: [TanStack Start](https://tanstack.com/start) + React 19 + TypeScript + Vite
- **Styling & UI**: Tailwind CSS v4 + Radix UI + KaTeX
- **Database & Auth**: Supabase (PostgreSQL + Row Level Security) + Drizzle migrations (`drizzle/migrations/`)
- **Exports**: `docx` (server-side Word export), `pptxgenjs` (PowerPoint export)
- **AI**: Lovable AI Gateway for ingestion/diagrams and school Gemini API key for step-by-step solutions & Telegram extraction

## Lovable

This project is connected to [Lovable](https://lovable.dev).

- **Live app**: https://teachaid-forge.lovable.app
- **Editor**: https://lovable.dev/projects/7af7acdf-60ca-45fd-a0b8-0e6f3281ccb2

Commits pushed to `main` on GitHub sync automatically with Lovable.

## Local Development

```sh
git clone https://github.com/Vdmj22/teachaid-forge.git
cd teachaid-forge
bun install   # or npm install
bun run dev   # or npm run dev
```

### Scripts

- `npm run dev` — Start Vite dev server
- `npm run build` — Production build
- `npm run test` — Run unit tests (`vitest run`)
- `npm run typecheck` — TypeScript check (`tsc --noEmit`)
- `npm run lint` — ESLint check
