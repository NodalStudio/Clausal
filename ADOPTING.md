# Adopting Clausal in a project

For a person or an agent working in a project that applies legal rules. The rules stay in that
project. [RFC 0002](rfcs/0002-a-pattern-to-adopt.md) gives the reasons.

## What the rules must meet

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
| C10 | **Easy to consult.** A page generated from the rules shows them to someone who does not read code.                                                                                                                                                                       | generated in CI, so it cannot differ from the rules         |
| C11 | **Reviewed** (recommended). A professional reads the rules on that page. The approval names the version of the rule that was read.                                                                                                                                       | by a person                                                 |

Two consequences:

- **Judgement stays a fact** ([RFC 0001](rfcs/0001-clauses-facts-and-evaluation.md) §1). A project may remember a person's answer and reuse
  it. The answer is an input of the rules, never a rule that replaces one.
- **A result can be explained.** It names the rule that decided, its version and the facts it
  read, so C1, C2 and C4 can be followed from a past result.

A table in the project's own language can meet all of it: RFC 0002 §4.1 shows a row.

## Steps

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
8. **Generate the page of the rules** (see below), and publish it where the people who apply them look.
9. **Have them reviewed** by a professional on that page, as soon as the project has one.

A project must not copy a rule from `examples/` without reading its source again: an example is
right on the day it was written, and nobody maintains it.

## The page of the rules

`review/` writes the page as one HTML file that asks nothing of the network.

- With the YAML clause: `pnpm clausal page rules.html <dir>`.
- With tables of your own: copy `review/` without `from-clauses.ts` and its test, and write the
  function that turns your tables into the `RulesPage` of `review/model.ts`; then call
  `renderPage()`. The labels of the page can be given in another language.

The questions of "Find my case" need the outcome of every combination of answers, "not answered"
included. Compute them with the function your product calls, never with a second reading of the
table: the page then shows what the product does.

Keep the licences in `review/fonts/` with the fonts.
