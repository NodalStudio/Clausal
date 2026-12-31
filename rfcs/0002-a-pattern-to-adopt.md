# RFC 0002 — A pattern to adopt in a project

- Status: **accepted and applied**
- Scope: what this repository is for, what a project must respect to follow it, how a project
  adopts it
- Changes: RFC 0001 §3, §7, and open questions 1 and 6 of its §9. The format and the
  evaluation semantics of RFC 0001 do not change.

## 1. Summary

Clausal is a pattern that a project adopts for the legal rules it applies. The rules live in
the project, in its language, next to the code that uses them. This repository holds:

- the **core**: ten requirements a project's rules must meet, and one recommendation (§4);
- one **written format** that meets them, the YAML clause of RFC 0001;
- one **reference engine** for that format, to copy or to read;
- **examples**, which are not a maintained body of law;
- an **adoption guide** (§5).

A project may follow the core with the YAML clause and the engine, or with tables in its own
language and no engine.

## 2. Motivation

RFC 0001 describes a format, an engine and `packs/`: sets of clauses per jurisdiction, kept in
this repository. That layout reads as a shared library of law that products depend on. It does
not fit how the rules are used:

- A rule is tied to its product. Its inputs are the facts that product records, and its outcome
  is that product's vocabulary (a tax code, a line of a schedule).
- A rule and the code that reads it change together, in one review and one release.
- A product covers the part of a law its users need. A shared pack would be judged on the rest.
- A product may already have typed decision tables. Rewriting them in YAML and adding an
  evaluator brings nothing if they already meet the same requirements.

What carries over from one product to the next is the discipline, not the rules.

## 3. Goals and non-goals

Goals

1. A project can tell, requirement by requirement, whether it follows the pattern.
2. The requirements do not depend on a file format, a language or an engine.
3. A person or an agent can adopt the pattern from this repository alone.

Non-goals

- Maintaining the law of a jurisdiction here.
- Publishing the engine as a package. A project that uses it copies it.
- Certifying a project: it checks itself, in its own CI.

## 4. The core

"Rule" below is whatever a project writes one rule as: a YAML clause, a row of a decision table,
a typed constant. C1 to C10 are required, and a machine checks them in
CI as far as the last column says. C11 is recommended: a project may start before it has a
professional who reviews, and says so.

| #   | Requirement                                                                                                                                                                                                                                                              | How it is checked                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| C1  | **Identified.** A rule has a stable id, and is one entry that can be read alone.                                                                                                                                                                                         | ids are unique                                              |
| C2  | **Sourced.** It cites the exact version of each article it was read from.                                                                                                                                                                                                | the reference has the registry's form                       |
| C3  | **Quoted.** Every rule carries the words it rests on, in the language of the text, whether or not it holds a figure: a condition is misread as easily as a rate. What the words do not settle is written in the rule. A legal value (a rate, a ceiling) appears in them. | the quote is in the article version; the value in the quote |
| C4  | **Dated.** It says from when, and until when, it applies. A past period is decided by the rule of its time.                                                                                                                                                              | successive versions leave no gap and no overlap             |
| C5  | **Exact.** Amounts and rates are decimals, and a rounding is written.                                                                                                                                                                                                    | types, lint                                                 |
| C6  | **Illustrated.** It carries examples, one at each threshold.                                                                                                                                                                                                             | every example is run                                        |
| C7  | **Unambiguous.** Two rules never decide the same situation, unless one is declared an exception of the other. File order never decides.                                                                                                                                  | the combinations of inputs are enumerated                   |
| C8  | **Unknown is not false.** A missing fact gives "incomplete" and names the fact. It is never read as "no" or as zero.                                                                                                                                                     | an example with the fact missing                            |
| C9  | **Uncovered is visible.** A situation no rule decides gives "unsupported". It never falls back on a usual treatment.                                                                                                                                                     | an example outside the rules                                |
| C10 | **Easy to consult.** A page generated from the rules shows them to someone who does not read code (§4.3).                                                                                                                                                                | generated in CI, so it cannot differ from the rules         |
| C11 | **Reviewed** (recommended). A professional reads the rules on that page. The approval names the version of the rule that was read.                                                                                                                                       | by a person                                                 |

Two consequences:

- **Judgement stays a fact** (RFC 0001 §1). A project may remember a person's answer and reuse
  it. The answer is an input of the rules, never a rule that replaces one.
- **A result can be explained.** It names the rule that decided, its version and the facts it
  read, so C1, C2 and C4 can be followed from a past result.

### 4.1 Without the YAML format

A row of a table can meet the core as it is. This one is synthetic:

```ts
{
  id: "xx.levy.purchase.reduced",
  valid: { from: "2020-01-01" },
  source: [
    { ref: "xx-act-12-a4@2020-01-01", quote: "the levy on printed books is 5 per cent" },
  ],
  when: { goods: ["printed_book"], charged: [true] },
  outcome: { rate: "0.05", deductible: true },
  examples: [
    { given: { goods: "printed_book", charged: true }, expect: "resolved" },
    { given: { goods: "printed_book" }, expect: "incomplete", missing: ["charged"] },
  ],
  uncertain: "The text does not say whether an electronic book is a printed book.",
}
```

### 4.2 With the YAML format and the engine

| Requirement | Engine 0.1                                                                                                                                               |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1, C4, C8  | checked or returned by the engine                                                                                                                        |
| C6          | every example is run; whether each threshold has one is left to the review                                                                               |
| C9          | returned at evaluation, but `clausal check` refuses a table that leaves a combination out (below)                                                        |
| C5          | exact decimals; a legal value written inside an expression is not detected                                                                               |
| C7          | proved for `Boolean` and `Enum` facts; other conditions are left to evaluation, and two unrelated clauses that answer the same question are not detected |
| C3          | the value is looked for in the quote; the quote is not looked for in the text                                                                            |
| C2          | a reference is required; nothing checks that it exists                                                                                                   |
| C10         | generated by `clausal page`                                                                                                                              |
| C11         | the page shows an approval it is given; the YAML clause has no place for one yet                                                                         |

C9 needs a change of the engine. A complete table is what catches a forgotten combination, so the
check stays; but an author has no way to write that a combination is known and not covered, and has
to give it some outcome. A row should be able to say `then: unsupported`. That is a change of the
format, left to its own RFC (§9).

A project that copies the engine adds what is missing in C2 and C3. Both need its own
access to the legal texts, which the engine does not have (RFC 0001 §3, goal 6).

### 4.3 The page of the rules

It is generated from the rules and never edited by hand. It shows:

- the list of the rules, searched by words and filtered by subject, by article, and by what the
  rule gives;
- for each rule: when it applies and what it gives, in plain sentences; the quoted words with a
  link to the official text; its dates; its examples; what the text does not settle;
- whether a professional approved it, and which version;
- the situations known not to be covered.

The sentences are generated from the conditions themselves, so that they say what the rule does
and not what its author meant. A static page is enough. The page holds no data of a company.

## 5. Adoption guide

This section is `ADOPTING.md`, which is the one kept up to date. It is written for a person or an
agent working in the project that adopts the pattern.

1. **Take stock.** List where the project applies a legal rule today: branches, constants,
   database rows, prompts. Note the values that have no source.
2. **Choose the written form.** Keep the project's own tables when the rules choose among a
   finite set of outcomes and the project already has a typed language. Take the YAML clause when
   people outside the code read the rules, or when several programs do. Take the engine only with
   the YAML clause.
3. **Record the choice** in one page of the project's documentation: the written form, where the
   rules live, the version of this repository that was read, and C1 to C11 with, for each, the
   check that enforces it or "not met" and why.
4. **Copy what is used.** With the engine: copy `engine/`, its tests and the licence, and note the
   commit. The copy belongs to the project, which may change it.
5. **Move one family of rules**, the one with the most tests. Keep the old code, run both on every
   combination of inputs, and remove the old code when they agree. A difference is settled by the
   text, not by the old code.
6. **Add the checks to CI**, in the order C1, C6, C7, C8, C9, then the ones that need the legal
   texts, C2 and C3.
7. **Write new rules from the text.** Read the article version, quote it, write the examples and
   their expected results before running them.
8. **Generate the page of the rules** (§4.3), and publish it where the people who apply them look.
9. **Have them reviewed** by a professional on that page, as soon as the project has one.

A project must not copy a rule from `examples/` without reading its source again: an example is
right on the day it was written, and nobody maintains it.

## 6. Changes to this repository

| Today                           | After                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `README.md`: format and engine  | opens on the pattern and the core; format and engine come second                                              |
| `packs/es-tax/`                 | `examples/es-tax/`, stated as unmaintained                                                                    |
| CI job `packs`                  | job `examples`, running `pnpm clausal check examples`                                                         |
| `engine/tests/packs.test.ts`    | `engine/tests/examples.test.ts`                                                                               |
| no adoption guide               | `ADOPTING.md`, from §5                                                                                        |
| `CONTRIBUTING.md`, "Clauses"    | an example is added when it shows something no other does, not to cover a law                                 |
| RFC 0001 §7, and `packs` in §9  | a note pointing here; the rest of the text is unchanged                                                       |
| `spec/` and `review/` (planned) | `spec/` is dropped until a project needs it; `review/` becomes the generated page of §4.3 for the YAML clause |

RFC 0001 §9 is settled on two points:

- **Question 1, standard or library:** neither. The core is the norm, and it is short; the engine
  is an example that works.
- **Question 6, licences:** everything here stays under Apache-2.0. A project's rules are its own,
  under the licence it chooses.

## 7. Drawbacks

- **Rules are written twice.** Two projects that apply the same article each write, test and
  review their own rule, and may read it differently. The quotes and versions make the difference
  easy to find; nothing finds it automatically.
- **Copies of the engine diverge.** A correction here does not reach them.
- **Conformance is declared.** A project that says it meets C3 and does not is caught by nobody
  else.

They are accepted because the alternative ties the release of every product to a shared
repository of law. If two projects end up maintaining the same rules, a shared pack between those
two is a new RFC, with that case as evidence.

## 8. Alternatives

- **Shared packs with a published engine** (RFC 0001 as it reads today): §2.
- **Text only, without an engine:** simpler, but the semantics of "incomplete", of exceptions and
  of validity are easier to settle on something that runs.
- **A template repository:** adoption happens in projects that already exist.

## 9. Open questions

1. How a decision table states that a combination is not covered (§4.2): a row with
   `then: unsupported`, or a list of combinations left out with the reason.
2. What the first adoption teaches is left to a later RFC: how a missing fact becomes a question
   with its possible answers, how a project reports which articles of a law it covers, and how an
   unsupported case becomes a proposed rule.
