# Clausal

A pattern for a project that applies legal rules: how to write each rule as a small, sourced,
dated and tested unit, and how to show the rules to people who do not read code. The rules live in
the project that uses them. This repository holds the requirements, a written format and its
engine, a generator for the page of the rules, and examples.

To use it in a project, start with [ADOPTING.md](ADOPTING.md).

**Status: draft format, experimental engine.** The pattern is set out in
[RFC 0002](rfcs/0002-a-pattern-to-adopt.md), the format in
[RFC 0001](rfcs/0001-clauses-facts-and-evaluation.md); comments and objections are welcome as
issues. Engine 0.1 implements the format for three kinds of clause (`parameter`, `calculation`,
`decision`) with exact decimals, typed expressions, exceptions, traces and the checks a set
of clauses must pass; what it leaves out, and what the RFC did not settle, is listed at the end of the RFC.

## What a clause looks like

```yaml
id: es.cit.client-entertainment.cap
kind: calculation
title: Client and supplier entertainment is deductible up to 1 % of net turnover
valid: { from: 2015-01-01 }
sources:
  - ref: es-boe-boe-a-2014-12328-a15@2015-01-01
    quote: >-
      los gastos por atenciones a clientes o proveedores serán deducibles con el límite del
      1 por ciento del importe neto de la cifra de negocios del período impositivo
params:
  rate: { value: 1 %, origin: literal, text: "1 por ciento" }
facts:
  entertainment: { type: "Money<EUR>", from: qualified }
  net_turnover: { type: "Money<EUR>", from: derived }
output:
  cap: net_turnover * rate
  deductible: min(entertainment, cap)
examples:
  - given: { entertainment: 1500.00 EUR, net_turnover: 100000.00 EUR }
    expect: { cap: 1000.00 EUR, deductible: 1000.00 EUR }
```

## Principles

- **One clause per file**, with its source, the quoted text, its conditions and its examples.
  Exceptions are declared against the clause they depart from, never nested.
- **Judgement is a fact, not a computation.** What a text leaves to a person ("was this a
  client invitation?") is a question answered by a person; clauses compute from the answer.
- **Unknown is not false.** A result is resolved, not applicable, incomplete, in conflict or
  unsupported, and says why.
- **Dated.** Every clause and parameter has a validity interval; a past period is recomputed
  under the law of its time.
- **Exact.** Decimal amounts, explicit rounding, typed units. No binary floating point.
- **Written by a model, reviewed by a person.** Clauses are drafted from the official text,
  machine-checked against it, then reviewed by a professional on a generated sheet, never in
  the code.

## What it is not

A library of law, a language for legal reasoning, a general-purpose rule engine, a workflow tool, or legal
advice. Nothing in this repository is a certified statement of the law.

## Layout

```
rfcs/        design documents
engine/      reference implementation in TypeScript: values, expressions, loader, evaluator,
             trace, checks, and the `clausal` command
examples/    clauses that show the format; nobody maintains them as a statement of the law
review/      the page of the rules: its model, its generator and its fonts
ADOPTING.md  what a project must meet, and the steps to get there
```

## Using it

```bash
pnpm install
pnpm clausal check examples             # load every clause, run the checks and the examples
pnpm clausal page rules.html examples   # the same, then the page of the rules
pnpm test
```

```ts
import { check, evaluate, readClauseFiles } from "./engine/index.ts";

const { set } = check(readClauseFiles("examples"));
const result = evaluate(
  set,
  "es.cit.client-entertainment.cap",
  { entertainment: "1500.00 EUR", net_turnover: "100000.00 EUR" },
  // The date the clause's anchor names: here the start of the tax period.
  { on: "2025-01-01" },
);
// result.state === "resolved"; result.value.deductible === "1000.0000 EUR"; result.trace
```

Node 24 runs the TypeScript sources directly; there is no build step.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[Apache-2.0](LICENSE).
