# RFC 0001 — Clauses, facts and evaluation

- Status: **draft**, for discussion
- Scope: the authoring format, the canonical model and the evaluation semantics of version 0.1

## 1. Summary

A format to write the operational consequences of legal texts as small, sourced, dated and
tested units ("clauses"), and a reference engine that evaluates them exactly and explains
every result back to the article version it comes from.

It is not a language for legal reasoning. A question the text leaves to judgement ("was this
meal a client invitation?", "is this misconduct serious?") is never computed: it is a
**fact qualified by a person**, and clauses compute from it.

## 2. Motivation

Two products need the same thing and have each grown their own partial answer:

- an accounting product that books documents and produces tax returns, where the legal rules
  are `if` branches without an id, a source or a date;
- a staff-scheduling and payroll product, where working-time limits exist in three diverging
  copies (code, database rows, solver configuration).

Both need: one clause per file, exceptions declared rather than nested, every figure traceable
to a dated article, past periods recomputed under the law of their time, exact amounts, and a
review a non-technical professional can do without reading code.

Two consumers with different shapes are the test of the abstraction: the first stresses
classification, aggregation and money; the second stresses constraints, intervals and
competing sources of rules.

## 3. Goals and non-goals

Goals

1. A clause is readable alone: its source, its quoted text, its conditions, its examples.
2. Evaluation is pure, deterministic and exact (no binary floating point).
3. Every result carries a state and a trace; "unknown" is never "false" and never zero.
4. Every clause and parameter has a validity interval; an evaluation names the date it applies.
5. A model drafts clauses from the official text; a machine check and then a person review them.
6. The engine has no dependency on a framework, a database or the network.

Non-goals (version 0.1)

- Modelling legal interpretation, or choosing between competing interpretations.
- A general-purpose programming language: no loops, recursion, I/O, clock or user functions.
- Workflow: a clause states that an obligation exists; the application tracks whether it was met.
- Form and file layouts of tax returns. A form changes on its own calendar, independently of
  the law that feeds it; layouts stay with the application that files them.
- Importing or exporting Publicodes, DMN or LegalRuleML. The model should stay mappable to
  them; no adapter is promised.

## 4. Model

### 4.1 Clause kinds

| Kind          | Produces                        | Example                               |
| ------------- | ------------------------------- | ------------------------------------- |
| `parameter`   | a dated value                   | a rate, a ceiling, a minimum duration |
| `calculation` | a value                         | the deductible part of an expense     |
| `decision`    | a qualification, from a table   | the VAT treatment of a purchase       |
| `constraint`  | satisfied / violated            | a minimum daily rest                  |
| `obligation`  | an obligation with its due date | a return to file for a period         |

Two further objects are not clauses:

- `fact`: a typed input, with where it comes from (`recorded`, `derived`, `qualified` by a person).
- `resolution`: how several clauses that answer the same question are articulated (§4.5).

### 4.2 A clause

```yaml
id: es.cit.client-entertainment.cap
kind: calculation
title: Client and supplier entertainment is deductible up to 1 % of net turnover
valid: { from: 2015-01-01 }
sources:
  - ref: es-boe-boe-a-2014-12328-a15@2024-12-22 # native id of the article version
    quote: >-
      los gastos por atenciones a clientes o proveedores serán deducibles con el límite del
      1 por ciento del importe neto de la cifra de negocios del período impositivo
    supports: [params.rate, output]
params:
  rate: { value: 1 %, origin: literal, text: "1 por ciento" }
facts:
  entertainment: { type: "Money<EUR>", from: qualified } # sum of expenses a person qualified
  net_turnover: { type: "Money<EUR>", from: derived }
anchor: period.end
output:
  cap: net_turnover * rate
  deductible: min(entertainment, cap)
  excess: entertainment - deductible
rounding: { cap: half_up to 0.01 EUR }
plain:
  en: Entertainment of clients and suppliers is deductible up to 1 % of the year's net turnover.
examples:
  - given: { entertainment: 1500.00 EUR, net_turnover: 100000.00 EUR }
    expect: { cap: 1000.00 EUR, deductible: 1000.00 EUR, excess: 500.00 EUR }
  - given: { entertainment: unknown, net_turnover: 100000.00 EUR }
    expect: incomplete
```

Rules of the format:

- Keys, ids and types are English. Quotes stay in the language of the source and are never
  translated. `plain` holds one reviewed sentence per review language.
- One logical clause per file. A clause is not an article: one article may yield several
  clauses, and a clause may cite several articles.
- Every literal that carries legal meaning is a named `param`, never a number inside an
  expression.

### 4.3 Values and where they come from

| Origin      | Example                             | What is checked                              |
| ----------- | ----------------------------------- | -------------------------------------------- |
| `literal`   | "1 por ciento", "vingt minutes"     | the text appears verbatim in the cited quote |
| `derived`   | 151.67 h = 35 h × 52 / 12           | the formula and its own parameters           |
| `external`  | the year's net turnover             | the provenance of the data                   |
| `qualified` | "this meal was a client invitation" | who answered, when, among which options      |

The verbatim check is a first barrier, not a proof: a clause can quote every figure correctly
and still invert the rule. The proof is the examples and the person's review (§6).

### 4.4 Types and expressions

Types: `Boolean`, `Integer`, `Decimal`, `Money<CUR>`, `Ratio`, `Duration`, `CalendarPeriod`,
`LocalDate`, `Interval<T>`, `Enum`, `Collection<T>`. A month is never 30 days; a calendar
period is not a duration; amounts in different currencies do not add.

Expressions are a **closed set of operators** over typed values: arithmetic, comparison,
`and` / `or` / `not`, `min` / `max`, `sum` / `count` over a collection of facts, `round`. They
are parsed to a typed tree that is the canonical form; the YAML text is one way to write it.

Version 0.1 deliberately has no user-defined functions, no local variables and no
conditionals inside an expression: a condition is a clause's `applies_if`, an alternative is
another clause. What the operators cannot express is a reviewed primitive of the engine,
versioned and documented, never arbitrary code in a pack.

### 4.5 Exceptions and competing sources

Inside one text, a special rule is declared against the rule it departs from:

```yaml
id: fr.labour.break.minors
exception_of: fr.labour.break.daily
applies_if: employee.age < 18 years
```

The engine builds the graph of exceptions. Two applicable exceptions of the same clause with
no order between them is a `conflict`, reported; file order and load order never decide.

Between sources (statute, branch agreement, company agreement, employer policy, contract),
there is **no built-in stack of overrides**. Clauses that answer the same question declare the
same `slot`; a `resolution` object, itself sourced and dated, says how candidates for that slot
are articulated: `explicit_precedence`, `most_protective` (with the order it compares on),
`cumulative`, `exclusive`, or `human_resolution` when the candidates are not comparable.

### 4.6 Time

- Validity is per clause and per parameter, as half-open intervals `[from, to)`.
- A clause names its `anchor`: the date whose law applies (`event.date`, `payment.date`,
  `period.start`, `period.end`, `each_day`). A period that straddles a change is never
  silently resolved to its start, its end or an average.
- Packs are published as immutable versions. An evaluation records the pack version and the
  clause revision it ran, so "what should the result have been" and "why did we produce that
  result then" are two answerable questions. Full bitemporal queries are left to the
  application's own journal.

### 4.7 Results

Every evaluation returns a state and a trace:

| State            | Meaning                                           |
| ---------------- | ------------------------------------------------- |
| `resolved`       | a value (a constraint: `satisfied` or `violated`) |
| `not_applicable` | the clause does not concern this situation        |
| `incomplete`     | facts are missing; the result lists which         |
| `conflict`       | competing clauses with no resolution              |
| `unsupported`    | no clause covers this situation                   |

Predicates use three-valued logic (`true and unknown = unknown`, `false and unknown = false`).
The absence of a clause never means "compliant".

The trace is a graph, not prose: result → clause and revision → parameters → facts → source
quotes, including the exceptions that fired and the candidates that were set aside.

## 5. Sources

A source reference is the **native identifier of an article version** in a registry
(for example `es-boe-boe-a-2014-12328-a15@2024-12-22`), with the hash of the text read. ELI
and other public identifiers are carried as aliases when they exist; they are not the primary
key, because not every authority publishes a stable URI for every version of every
subdivision. Private sources (a company agreement, a contract) get an internal id, a version
and a hash.

## 6. Authoring and review

1. A model drafts clause, parameters and examples **from the text of the article version**,
   never from memory.
2. CI refuses: a source that does not exist in the registry; a quote that is not in the
   source; a `literal` whose text is not in its quote; a unit or type error; a cycle; a gap or
   overlap in validity; unordered exceptions; a decision table with a gap or an overlap; a
   failing example.
3. A person reviews a **generated sheet**, never the YAML: the quoted text, a description of
   the executable rule generated from the typed tree (so `>` reads "strictly more than" and
   cannot drift from the code), the exceptions, the examples, and a form to enter a new case
   **with the result they expect before seeing the engine's**.
4. An approval is a separate object bound to the hash of the clause and of the sources read.

## 7. Repository layout

```
spec/        the canonical model as JSON Schema, and this RFC series
engine/      reference implementation (TypeScript): loader, types, evaluator, trace, checks
review/      the generated review sheet
packs/       es-tax, fr-labour, … (each a set of clauses with its sources and examples)
```

## 8. First clauses

Version 0.1 is driven by about twenty clauses chosen because they are different, not because
they are many:

- Spanish tax: the entertainment cap above with its qualified fact, the VAT treatment of a
  purchase as a decision table, a dated rate, one filing obligation.
- French labour: a daily break and its exception for minors, a maximum daily duration, a
  daily rest, a twelve-week rolling average, one branch-agreement derogation.

## 9. Open questions

1. **Standard or library?** A normative spec with conformance tests and TypeScript as the
   reference implementation, or a library whose behaviour is the spec.
2. **Escape hatch.** Are engine primitives enough, or do packs need typed pure functions?
3. **Several interpretations.** One canonical pack per jurisdiction, or selectable
   interpretation profiles with their documented assumptions.
4. **Assumptions.** May a caller evaluate "under hypotheses" (useful to a scheduler, dangerous
   for a tax return), and how are they marked in the result?
5. **Who approves.** One professional per clause, or two for sensitive ones.
6. **Licences.** Open engine with open packs, or open engine and maintained packs apart.
7. **Constraints and solvers.** Which subset of expressions must compile to a solver, and how
   a constraint that does not compile is reported rather than dropped.
