import { describe, expect, it } from "vitest";
import { check } from "../check.ts";
import { codes, expression, synthetic } from "./helpers.ts";

const messages = (...texts: string[]): string[] =>
  check(texts.map((text, i) => ({ file: `clause-${i + 1}.yaml`, text }))).issues.map(
    (i) => i.message,
  );

const revision = (id: string, valid: string): string => synthetic(id, `valid: ${valid}\n`);
const exception = (id: string, extra: string): string =>
  synthetic(
    id,
    `exception_of: synthetic.general
facts:
  base: { type: Decimal, from: recorded }
  member: { type: Boolean, from: recorded }
  status: { type: "Enum<student | retired | other>", from: recorded }
output:
  result: base
${extra}`,
  );

describe("check", () => {
  it("passes a sound set", () => {
    expect(codes(synthetic("synthetic.one", ""), synthetic("synthetic.two", ""))).toEqual([]);
  });

  it("fires on duplicate ids", () => {
    expect(codes(synthetic("synthetic.one", ""), synthetic("synthetic.one", ""))).toEqual([
      "duplicate-id",
    ]);
  });

  it("fires on a source without quote", () => {
    expect(codes(synthetic("synthetic.one", "sources:\n  - ref: synthetic-text@1\n"))).toEqual([
      "source-without-quote",
    ]);
    expect(
      codes(synthetic("synthetic.one", 'sources:\n  - { ref: synthetic-text@1, quote: "  " }\n')),
    ).toEqual(["source-without-quote"]);
  });

  it("fires on a literal param whose text is not verbatim in a quote", () => {
    const withParam = (param: string) =>
      synthetic("synthetic.one", `params:\n  rate: ${param}\noutput:\n  result: rate\n`);
    expect(codes(withParam('{ value: 10 %, origin: literal, text: "10 percent" }'))).toEqual([]);
    expect(codes(withParam('{ value: 10 %, origin: literal, text: "10  percent" }'))).toEqual([]);
    expect(codes(withParam('{ value: 12 %, origin: literal, text: "12 percent" }'))).toEqual([
      "literal-not-in-quote",
    ]);
    expect(codes(withParam('{ value: 10 %, origin: literal, text: "10 Percent" }'))).toEqual([
      "literal-not-in-quote",
    ]);
    expect(codes(withParam("{ value: 10 %, origin: literal }"))).toEqual(["literal-not-in-quote"]);
    expect(codes(withParam("{ value: 10 %, origin: derived }"))).toEqual([]);
  });

  it("looks for a literal only in the quotes that declare they support it", () => {
    const sources = (supports: string) => `sources:
  - { ref: synthetic-text@1, quote: the rate is 10 percent }
  - { ref: synthetic-text@2, quote: nothing about a rate, supports: [${supports}] }
params:
  rate: { value: 10 %, origin: literal, text: "10 percent" }
output:
  result: rate
`;
    expect(codes(synthetic("synthetic.one", sources("output")))).toEqual([]);
    expect(codes(synthetic("synthetic.one", sources("params.rate")))).toEqual([
      "literal-not-in-quote",
    ]);
    expect(codes(synthetic("synthetic.one", sources("params.other")))).toEqual(["schema"]);
  });

  it("fires on unit and type errors", () => {
    expect(codes(expression("a + b", { a: "Money<EUR>", b: "Money<USD>" }))).toEqual(["type"]);
    expect(codes(expression("a > b", { a: "Money<EUR>", b: "Ratio" }))).toEqual(["type"]);
    expect(codes(expression("a / b"))).toEqual(["type"]);
    expect(codes(expression("a +"))).toEqual(["syntax"]);
    expect(codes(expression("a", { a: "Duration" }))).toEqual(["type"]);
    expect(codes(synthetic("synthetic.one", "applies_if: base + 1\n"))).toEqual(["type"]);
    expect(
      codes(synthetic("synthetic.one", "rounding: { result: half_up to 0.01 EUR }\n")),
    ).toEqual(["type"]);
  });

  it("fires on a cycle between outputs, and on an output used before it is declared", () => {
    const outputs = (text: string) =>
      synthetic(
        "synthetic.one",
        `facts:\n  base: { type: Decimal, from: recorded }\noutput:\n${text}`,
      );
    expect(codes(outputs("  first: second + base\n  second: first * 2\n"))).toEqual(["cycle"]);
    expect(messages(outputs("  first: second + base\n  second: first * 2\n"))).toEqual([
      "outputs depend on each other: first -> second -> first",
    ]);
    expect(codes(outputs("  first: first + base\n"))).toEqual(["cycle"]);
    expect(codes(outputs("  first: second + base\n  second: base * 2\n"))).toEqual(["type"]);
    expect(codes(outputs("  second: base * 2\n  first: second + base\n"))).toEqual([]);
  });

  it("fires on overlapping validity within a lineage", () => {
    const first = (valid: string) => revision("synthetic.rule", valid);
    const second = revision("synthetic.rule@2022-01-01", "{ from: 2022-01-01 }");
    expect(codes(first("{ from: 2020-01-01, to: 2022-01-01 }"), second)).toEqual([]);
    expect(codes(first("{ from: 2020-01-01, to: 2022-06-01 }"), second)).toEqual([
      "validity-overlap",
    ]);
    expect(codes(first("{ from: 2020-01-01 }"), second)).toEqual(["validity-overlap"]);
    expect(codes(second, first("{ from: 2020-01-01 }"))).toEqual(["validity-overlap"]);
  });

  it("fires on a gap in validity within a lineage", () => {
    const second = revision("synthetic.rule@2022-01-01", "{ from: 2022-01-01 }");
    expect(
      codes(revision("synthetic.rule", "{ from: 2020-01-01, to: 2021-12-31 }"), second),
    ).toEqual(["validity-gap"]);
  });

  it("ties a revision's suffix to its valid.from", () => {
    expect(codes(revision("synthetic.rule@2022-01-01", "{ from: 2022-02-01 }"))).toEqual([
      "schema",
    ]);
    expect(codes(revision("synthetic.rule", "{ from: 2022-02-01, to: 2022-02-01 }"))).toEqual([
      "schema",
    ]);
  });

  it("fires on unordered exceptions", () => {
    const general = synthetic("synthetic.general", "");
    const members = exception("synthetic.members", "applies_if: member\n");
    expect(
      codes(general, members, exception("synthetic.students", "applies_if: status == 'student'\n")),
    ).toEqual(["unordered-exceptions"]);
    expect(
      messages(
        general,
        members,
        exception("synthetic.students", "applies_if: status == 'student'\n"),
      )[0],
    ).toContain("both apply when member=true, status=student");
    expect(codes(general, members, exception("synthetic.unconditional", ""))).toEqual([
      "unordered-exceptions",
    ]);
  });

  it("accepts exceptions that cannot apply together, or never at the same time", () => {
    const general = synthetic("synthetic.general", "");
    const students = exception("synthetic.students", "applies_if: status == 'student'\n");
    expect(
      codes(general, students, exception("synthetic.retired", "applies_if: status == 'retired'\n")),
    ).toEqual([]);
    expect(
      codes(
        general,
        students,
        exception("synthetic.members", "applies_if: member and status != 'student'\n"),
      ),
    ).toEqual([]);
    const until = exception("synthetic.early", "valid: { from: 2020-01-01, to: 2021-01-01 }\n");
    const after = exception("synthetic.late", "valid: { from: 2021-01-01 }\n");
    expect(codes(general, until, after)).toEqual([]);
  });

  it("fires on an exception of a clause that is not in the set, and on a cycle of exceptions", () => {
    expect(codes(exception("synthetic.members", "applies_if: member\n"))).toEqual([
      "unknown-parent",
    ]);
    const a = synthetic("synthetic.a", "exception_of: synthetic.b\n");
    const b = synthetic("synthetic.b", "exception_of: synthetic.a\n");
    expect(codes(a, b)).toEqual(["cycle", "cycle"]);
  });

  it("fires on a failing example, and runs the incomplete form", () => {
    const withExamples = (examples: string) => synthetic("synthetic.one", `examples:\n${examples}`);
    expect(
      codes(
        withExamples(
          '  - { given: { base: "2.50" }, expect: { result: "2.5" } }\n  - { given: {}, expect: incomplete }\n',
        ),
      ),
    ).toEqual([]);
    expect(
      codes(withExamples('  - { given: { base: "2.50" }, expect: { result: "3" } }\n')),
    ).toEqual(["example-failed"]);
    expect(
      messages(withExamples('  - { given: { base: "2.50" }, expect: { result: "3" } }\n')),
    ).toEqual(["example 1: result: expected 3, got 2.50"]);
    expect(messages(withExamples('  - { given: { base: "2.50" }, expect: incomplete }\n'))).toEqual(
      ["example 1: expected incomplete, got resolved"],
    );
    expect(messages(withExamples("  - { given: {}, expect: { result: 1 } }\n"))).toEqual([
      "example 1: expected a value, got incomplete (missing: base)",
    ]);
    expect(messages(withExamples('  - { given: { base: "1" }, expect: { other: 1 } }\n'))).toEqual([
      'example 1: the clause has no output "other"',
    ]);
    expect(
      messages(withExamples("  - { given: { base: 1 EUR }, expect: { result: 1 } }\n")),
    ).toEqual(['example 1: fact base: "1 EUR" is not a Decimal']);
    expect(
      codes(withExamples('  - { on: 2019-01-01, given: { base: "1" }, expect: not_applicable }\n')),
    ).toEqual([]);
  });

  it("refuses unknown keys, unknown kinds and what version 0.1 does not have", () => {
    expect(codes(synthetic("synthetic.one", "slot: synthetic.question\n"))).toEqual(["schema"]);
    expect(codes(synthetic("synthetic.one", "kind: constraint\n"))).toEqual(["schema"]);
    expect(codes(synthetic("synthetic.one", "anchor: each_day\n"))).toEqual(["schema"]);
    expect(
      codes(synthetic("synthetic.one", "params:\n  rate: { value: 10 %, origin: external }\n")),
    ).toEqual(["schema"]);
    expect(codes("id: [not, a, clause")).toEqual(["schema"]);
  });

  it("keeps each kind to its own keys", () => {
    const parameter = (extra: string) =>
      synthetic(
        "synthetic.rate",
        `kind: parameter\nparams:\n  rate: { value: 10 %, origin: derived }\n${extra}`,
      );
    expect(codes(parameter(""))).toEqual([]);
    expect(codes(parameter("output:\n  double: rate * 2\n"))).toEqual(["schema"]);
    expect(codes(parameter("facts:\n  base: { type: Decimal, from: recorded }\n"))).toEqual([
      "schema",
    ]);
    expect(codes(synthetic("synthetic.rate", "kind: parameter\n"))).toEqual(["schema"]);
    expect(codes(synthetic("synthetic.one", "kind: calculation\n"))).toEqual(["schema"]);
    expect(
      codes(synthetic("synthetic.one", "params:\n  base: { value: 1, origin: derived }\n")),
    ).toEqual(["schema"]);
  });
});
