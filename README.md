# Exam Forge

Build a full-stack, production-grade CBSE/ICSE Academic Question Bank & Worksheet Designer web application called "ExamForge Studio" using React 18, TypeScript, Tailwind CSS, and an Express backend.

---

### 1. CORE PURPOSE & DOMAIN
The application is a centralized workspace for educators, teachers, and curriculum creators to:
1. Ingest exam papers and questions in bulk from pasted text, images, or PDFs using Gemini multimodal vision.
2. Structure questions according to strict educational guidelines (e.g., CBSE/ICSE) with flawless LaTeX math equations, diagrams, and metadata (Marks, Chapters, Year, Difficulty, Question Types).
3. Detect duplicate and variant questions against the existing database before saving.
4. Curate, tag, edit, and organize an extensive searchable question repository.
5. Assemble custom exam papers and worksheets into formatted sections (Section A to E) and export them to print-ready PDF and clean DOCX with school headers and watermarks.

---

### 2. KEY MODULES & USER FLOWS

#### A. Ingestion Terminal (Bulk AI Ingestion)
- **Multi-Input**: Support both direct text pasting and file upload (PDF documents, scanned exam images).
- **Subject & Scope Selectors**: Dropdowns for Subject (Mathematics, Physics, Chemistry, Biology, etc.), Class Level (Class 9 to 12), Target Exam/Board (CBSE, ICSE, State Boards, JEE, NEET), and Default Year.
- **Strict Academic Extraction Engine (Server-Side Gemini)**:
  - **LaTeX Formatting**: Convert all inline math to `$formula$` and display math to `$$formula$$`. Force `\dfrac` instead of `\frac` for clean fraction readability.
  - **Option Separation**: For MCQs, enforce that options (A), (B), (C), (D) or sub-parts (i), (ii), (iii) are always on their own separate lines.
  - **Question Number Stripping**: Remove original question numbers (e.g., "Q1.", "18.") so questions remain modular.
  - **Marks Standards**:
    - Assertion-Reasoning = 1 Mark.
    - Short Answer = 2 or 3 Marks.
    - Case Study / Passage Questions = 4 Marks (with sub-questions and internal "OR" choices bundled together in a single item).
    - Long Answer = 5 Marks.
  - **Diagram Extraction**: Extract detailed textual descriptions of geometric figures, circuit diagrams, or graphs into a `figureDescription` field rather than dropping them.
- **Pre-Ingest Review Table**:
  - Live KaTeX rendered preview of all extracted questions.
  - Batch duplicate check comparing incoming questions against existing repository items (flagging as EXACT, SIMILAR, VARIANT, or UNIQUE).
  - Checkbox selection to edit or discard questions before committing to the repository.

#### B. Question Bank Repository & Management
- **Search & Multi-Filter Bar**:
  - Full-text search across question content and chapter tags.
  - Faceted filters: Subject, Class, Marks (1, 2, 3, 4, 5+), Year, Chapter/Unit, Difficulty (Easy, Medium, Hard).
- **Question Cards**:
  - Live KaTeX mathematical formula rendering.
  - Metadata badges: Marks pill, Year pill, Difficulty indicator, Chapter chip.
  - Actions per card: Quick Edit, Generate/Attach Diagram, AI Step-by-Step Solution, Google Search Fact-Check, Suggest 3 Similar Questions, Add to Current Worksheet.
- **Batch Actions**: Bulk mark assignment, bulk chapter re-tagging, batch AI text refinement, and bulk deletion with safety confirmation and undo toast.

#### C. Interactive Worksheet & Exam Paper Designer
- **Paper Configuration Header**:
  - School / Institution Name, Exam Title (e.g., "Half-Yearly Examination 2026-27"), Subject, Class, Time Allowed (e.g., "3 Hours"), and Maximum Marks.
  - General Instructions editor (e.g., Section distributions, internal choice rules, calculator usage).
- **Section Builder (CBSE Paper Pattern)**:
  - Organize selected questions into customizable sections:
    - **Section A**: 1-Mark Multiple Choice & Assertion-Reasoning questions.
    - **Section B**: 2-Mark Short Answer questions.
    - **Section C**: 3-Mark Short Answer questions.
    - **Section D**: 5-Mark Long Answer questions.
    - **Section E**: 4-Mark Case-based Integrated questions.
  - Real-time tally of total marks and estimated completion time.
  - Drag-and-drop or Up/Down controls to reorder questions inside or between sections.
- **Export & Print Engine**:
  - Print-friendly CSS view with standard page breaks, headers, footers, and optional watermark.
  - Server-side DOCX export via Pandoc or `docx` package converting Markdown + LaTeX into editable Word files.
  - Answer Key / Marking Scheme generator tab.

---

### 3. TECHNICAL ARCHITECTURE

- **Frontend**:
  - React 18 with TypeScript and Tailwind CSS.
  - `katex` and `react-katex` for crisp mathematical typesetting.
  - `lucide-react` for icons.
  - `motion/react` for smooth transitions.
- **Backend (Express + Node.js)**:
  - Express server running on port 3000 (`0.0.0.0`) handling API routes, then proxying Vite for client assets.
  - `/api/gemini/action`: Secure server-side proxy for all Gemini API requests to prevent exposing API keys to the browser.
  - `/api/export-docx`: Pandoc/markdown converter producing formatted `.docx` downloads.
- **AI Integration (@google/genai)**:
  - Model: Use `gemini-flash-latest` or `gemini-3.8-flash` with structured JSON schemas (`responseSchema`) for question extraction, duplicate analysis, and solutions.
  - Resilience: Automatic retry loop with exponential backoff and fallback models to handle temporary rate limits or spikes smoothly.
- **Data Persistence**:
  - Dual-mode architecture: Firebase Firestore for cloud sync and user accounts, paired with a robust client-side `localStorage` guest fallback mode so educators can use the tool immediately without forced login walls.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://teachaid-forge.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/7af7acdf-60ca-45fd-a0b8-0e6f3281ccb2).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
