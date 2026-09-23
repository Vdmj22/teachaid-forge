# Prevent Gemini quota errors from blanking the app

## What will change
- Detect Gemini rate-limit responses and read the provider's retry delay instead of repeatedly spending requests during the same quota window.
- Return a short, user-friendly quota message with a retry time while preserving the existing high-demand retry behavior.
- Catch extraction failures on the Ingestion Terminal so the current text, files, and page remain visible rather than triggering a blank-screen runtime error.
- Verify the build and exercise the quota-error path in the browser.

## Technical details
- Introduce a typed Gemini service error carrying a safe message and optional retry delay.
- Retry temporary server overloads, but avoid automatic retries for hard free-tier quota exhaustion.
- Wrap the extraction server-function call in guarded UI error handling and always reset the loading state.
