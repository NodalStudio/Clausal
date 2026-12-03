# Clausal — agent notes

A public repository: a format for legal rules as code and its reference engine. The design
lives in `rfcs/`; read the accepted RFCs before proposing or writing anything. The rules for
contributions are in `CONTRIBUTING.md` and apply to agents as written.

## Hard rules

- **Never commit or push unprompted.** When asked to commit: gitmoji on feature branches
  (one emoji, capitalised one-line subject), conventional commits on `main` through the
  squash-merged PR title. No `Co-Authored-By`, no attribution of any kind.
- **Never encode a legal value from memory.** Read the article version, quote it, cite it. If
  the text is not available, say so and stop; do not fill the gap.
- **This repository is public.** Nothing private goes in: no client or company names, no real
  documents, no figures from a real company's books, no content of a private repository.
- A format or semantics change is an RFC first.
- No dependency on a framework, a database or the network in the engine.
- "It compiles" is not "it works": run the checks before declaring done.
- End every task with a proposed commit message.
