# ExamForge Gemini and diagram workflow

## What will change
- Add a secure `/api/gemini/action` server endpoint backed by the user-provided `GEMINI_API_KEY`.
- Route PDF/image question extraction, step-by-step solutions, similar-question creation, refinements, and diagram generation through Gemini.
- Keep all Gemini credentials and prompts server-side, with structured validation and clear provider errors.
- Add a “Generate diagram” action for questions with a figure description, preview the result, and save it with the question in the local question bank.
- Include saved diagrams in the paper preview and exports where supported.

## End-to-end verification
- Download one official public CBSE sample-paper PDF.
- Upload it through the Ingestion Terminal and verify extraction, duplicate review, editing, and saving.
- Add representative 1, 2, 3, 4, and 5-mark questions so Sections A–E are populated and verify paper preview and Word export.
- Test solution generation and one figure-description-to-diagram flow through the real Gemini endpoint.

## Technical details
- Use TanStack server routes rather than Express, matching the deployed app runtime.
- Use the official Gemini REST API with the exact model supported by the configured key; preserve multimodal PDF/image input and structured JSON output.
- Store generated diagram data with each local question so it survives reloads on the same device.
- No cloud account sync is included in this pass.

## Blocker
The secure Gemini key form was declined. Implementation can proceed, but live Gemini verification requires adding `GEMINI_API_KEY` when prompted again.
