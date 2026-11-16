# Telegram upload check (16 Nov, 9:09 PM IST)

## What was found
- Latest Telegram upload saved 12 vector questions (Class 12).
- None were exact copies of questions already in the bank, so nothing was skipped this time.
- 1 question ("If a = 4i - j + k and b = 2i - 2j + ...") looks very close to an older question in the bank. The bot only skips exact matches, so this near-copy was saved.

## Optional improvement (only if you want it)
- Bot also skips near-copies (same question with slightly changed wording), using the same similarity check the in-app Ingest page uses.
- Bot reply will list which questions were skipped.

No change is needed if you are happy with exact-match skipping only.
