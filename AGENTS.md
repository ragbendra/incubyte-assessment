# Rules for AI assistants (Codex)

1. This PRD is the source of truth. Add no feature, endpoint, field, screen, file, dependency or env var that it does not list. If something seems needed, ask.
2. Work on one stage (section 9) at a time. Stop at the end of each stage.
3. Red first: write the stage's failing tests, run them, show the failure, then stop for human approval.
4. Green: write the smallest code that passes. No abstraction without two real uses today.
5. Refactor only when everything is green, as its own change.
6. Never edit a test to make it pass without human approval.
7. If anything is unclear or conflicts with the Spec, stop and ask. Do not guess.
8. Anything the PRD does not settle goes in `docs/decisions.md` as a short proposed entry.
9. Do not write tests only to raise coverage.
10. No browser automation, screenshots, mutation testing, or deployment work unless asked.
11. Keep Docker, nginx, CI and Makefile work to the minimum each stage needs. Full versions belong to the last stage.

After red, stop and wait for my approval. I commit; you don't.

At each stop, give me the commit message (section 14 format, two empty lines before the trailer, Codex trailer only).
