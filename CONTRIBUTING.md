# Contributing

## Design changes

A change to the format or to the evaluation semantics starts as an RFC in `rfcs/`, numbered
in order, discussed in a pull request. Code follows an accepted RFC.

## Clauses

- An example is added when it shows something no other does, not to cover a law.
- Every legal value is **read from the official text**, never recalled from memory, a model's
  included. A clause cites the exact version of the article it encodes and quotes it in the
  language of the source; quotes are never translated or paraphrased.
- What the text does not settle is not guessed: it is left out, or marked for a professional
  to decide.
- A clause ships with examples, including one at each threshold.

## Language

Everything is in English: identifiers, keys, comments, commits, pull requests, issues. The two
exceptions are legal quotes (original language) and terms of art without an exact equivalent,
which keep their official name (`modelo`, `convention collective`).

## Code

- Amounts are decimal strings or exact decimals, never binary floats.
- The engine is pure: no I/O, no clock, no network, no framework.
- Comments document behaviour or constraints, never the history of a change.
- Prefer the simple solution; three similar lines beat a premature abstraction.

## Git

- Linear history. Pull requests are squash-merged; the PR title becomes the commit on `main`
  and must be a [Conventional Commit](https://www.conventionalcommits.org/)
  (`feat(engine): …`, `docs(rfc): …`). Commits on a branch are free-form.
- A pull request states what it delivers, not how it was produced.

## What must not be committed

- Real personal or company data (names, tax ids, documents, filed returns): use placeholders
  such as `Test SL` and `user@example.invalid`.
- Keys, tokens or credentials.
- Legal corpora or other third-party material whose licence does not allow redistribution:
  cite it, do not copy it wholesale.

## Checks

```bash
pnpm install
pnpm fmt:check             # formatting (oxfmt); fix with pnpm fmt
pnpm lint                  # oxlint, correctness rules as errors
pnpm typecheck             # tsc --noEmit
pnpm test                  # vitest: the engine, the page and every example of every clause
pnpm clausal check examples   # the checks a set of clauses must pass (CI job "examples")
```

`clausal check` refuses: an unknown key; a duplicate id; a source without quote; a `literal`
whose text is not verbatim in a quote; a unit or type error; a cycle; a gap or an overlap in
the validity of a clause's revisions; exceptions that can apply together, or that give one
fact two types; a decision table in which a combination of inputs matches no row or several; a
failing example.
