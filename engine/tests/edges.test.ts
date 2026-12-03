// The edges of the format and of evaluation: names, `supports` targets, guards, examples, cycles
// and the trace's way back to the quotes. Synthetic clauses only.

import { describe, expect, it } from "vitest";
import { check } from "../check.ts";
import { evaluate } from "../evaluate.ts";
import { parseExpression } from "../expr.ts";
import { codes, expression, setOf, synthetic } from "./helpers.ts";

const on = "2020-01-01";
const messages = (...texts: string[]): string[] =>
  check(texts.map((text, i) => ({ file: `clause-${i + 1}.yaml`, text }))).issues.map(
    (i) => i.message,
  );

describe("supports", () => {
  const rate = (name: string, supports: string, extra = "") =>
    synthetic(
      "synthetic.one",
      `sources:
  - { ref: synthetic-text@1, quote: the rate is 10 percent, supports: [${supports}] }
params:
  ${name}: { value: 10 %, origin: literal, text: "10 percent" }
output:
  result: ${name}
${extra}`,
    );

  it("names a dotted param or output by its whole name", () => {
    expect(codes(rate("allowance.rate", "params.allowance.rate"))).toEqual([]);
    expect(codes(rate("rate", "params.rate, output.result"))).toEqual([]);
  });

  it("refuses a target the clause does not have, whatever its first segment", () => {
    expect(codes(rate("rate", "params.rate.typo"))).toEqual(["schema"]);
    expect(codes(rate("rate", "output.result.typo"))).toEqual(["schema"]);
    expect(codes(rate("rate", "params.constructor"))).toEqual(["schema"]);
    expect(codes(rate("rate", "output.constructor"))).toEqual(["schema"]);
    expect(codes(rate("rate", "applies_if"))).toEqual(["schema"]);
  });

  it("names the validity, and the anchor of a clause that has one", () => {
    expect(codes(rate("rate", "valid"))).toEqual([]);
    expect(codes(rate("rate", "anchor", "anchor: period.start\n"))).toEqual([]);
    expect(codes(rate("rate", "anchor"))).toEqual(["schema"]);
  });
});

describe("and / or", () => {
  const guarded = (condition: string) =>
    setOf(
      synthetic(
        "synthetic.guarded",
        `facts:
  a: { type: Decimal, from: recorded }
  b: { type: Decimal, from: recorded }
applies_if: ${condition}
output:
  result: a
`,
      ),
    );
  const state = (condition: string, facts: Record<string, string>) =>
    evaluate(guarded(condition), "synthetic.guarded", facts, { on }).state;

  it("do not evaluate their right operand once the left one decides", () => {
    const zero = { a: "5", b: "0" };
    expect(state("b != 0 and round(a / b, down, 1) > 2", zero)).toBe("not_applicable");
    expect(state("b == 0 or round(a / b, down, 1) > 2", zero)).toBe("resolved");
    expect(state("b != 0 and round(a / b, down, 1) > 2", { a: "7", b: "2" })).toBe("resolved");
    expect(state("b != 0 and round(a / b, down, 1) > 2", { a: "unknown", b: "0" })).toBe(
      "not_applicable",
    );
  });

  it("show the operand they skipped as not evaluated", () => {
    const result = evaluate(
      guarded("b != 0 and round(a / b, down, 1) > 2"),
      "synthetic.guarded",
      { a: "5", b: "0" },
      { on },
    );
    expect(result.trace.applies_if!.args![1]).toEqual({
      op: "gt",
      type: "Boolean",
      value: "not evaluated",
    });
  });

  it("still evaluate the right operand when the left one is unknown", () => {
    const applies = (condition: string, facts: Record<string, string>) =>
      evaluate(guarded(condition), "synthetic.guarded", facts, { on }).trace.applies_if!.value;
    expect(applies("a > 1 and b > 1", { b: "0" })).toBe("false");
    expect(applies("a > 1 or b > 1", { b: "2" })).toBe("true");
    expect(applies("a > 1 and b > 1", { b: "2" })).toBe("unknown");
  });

  it("leave an unguarded division by zero an error", () => {
    expect(() => state("round(a / b, down, 1) > 2 and b != 0", { a: "5", b: "0" })).toThrow(
      "division by zero",
    );
  });
});

describe("examples", () => {
  const withExamples = (examples: string) => synthetic("synthetic.one", `examples:\n${examples}`);

  it("compare numbers by value, whether written as an Integer or as a Decimal", () => {
    expect(codes(withExamples("  - { given: { base: 5 }, expect: { result: 5.0 } }\n"))).toEqual(
      [],
    );
    expect(codes(withExamples("  - { given: { base: 5.0 }, expect: { result: 5 } }\n"))).toEqual(
      [],
    );
    expect(codes(withExamples("  - { given: { base: 5 }, expect: { result: 6.0 } }\n"))).toEqual([
      "example-failed",
    ]);
    expect(codes(withExamples("  - { given: { base: 5 }, expect: { result: 5 EUR } }\n"))).toEqual([
      "example-failed",
    ]);
  });

  it("refuse a given name that is not a fact of the clause or of its exceptions", () => {
    expect(messages(withExamples("  - { given: { bse: 5 }, expect: incomplete }\n"))).toEqual([
      'example 1: given "bse" is not a fact of synthetic.one or of its exceptions',
    ]);
    const exception = synthetic(
      "synthetic.one.members",
      `exception_of: synthetic.one
facts:
  base: { type: Decimal, from: recorded }
  member: { type: Boolean, from: recorded }
applies_if: member
output:
  result: base * 2
`,
    );
    expect(
      codes(
        withExamples("  - { given: { base: 5, member: true }, expect: { result: 10 } }\n"),
        exception,
      ),
    ).toEqual([]);
  });

  it("refuse an expect that compares nothing", () => {
    expect(codes(withExamples("  - { given: { base: 5 }, expect: {} }\n"))).toEqual(["schema"]);
  });

  it("refuse an expected output named like a property of every object", () => {
    expect(
      messages(withExamples("  - { given: { base: 5 }, expect: { constructor: 5 } }\n")),
    ).toEqual(['example 1: the clause has no output "constructor"']);
  });
});

describe("evaluate", () => {
  it("ignores a fact the clause does not declare: one set of facts serves several clauses", () => {
    const set = setOf(synthetic("synthetic.one", ""));
    expect(evaluate(set, "synthetic.one", { base: "5", other: "1" }, { on }).value).toEqual({
      result: "5",
    });
  });

  it("refuses a fact that is not given as text", () => {
    const set = setOf(synthetic("synthetic.one", ""));
    const float = { base: 0.1 + 0.2 } as unknown as Record<string, string>;
    expect(() => evaluate(set, "synthetic.one", float, { on })).toThrow(
      "fact base must be given as text",
    );
  });

  it("is unsupported on a date no revision of the clause covers", () => {
    const set = setOf(synthetic("synthetic.one", ""));
    expect(evaluate(set, "synthetic.one", { base: "5" }, { on: "2019-12-31" })).toMatchObject({
      state: "unsupported",
      trace: { reason: "outside_validity" },
    });
  });
});

describe("cycles of exceptions", () => {
  const a = synthetic(
    "synthetic.a",
    'exception_of: synthetic.b\nexamples:\n  - { given: { base: "1" }, expect: { result: "1" } }\n',
  );
  const b = synthetic("synthetic.b", "exception_of: synthetic.a\n");

  it("are reported by check, which does not run the examples of the clauses in them", () => {
    expect(codes(a, b)).toEqual(["cycle", "cycle"]);
  });

  it("are an error at evaluation, not an endless recursion", () => {
    expect(() => evaluate(setOf(a, b), "synthetic.a", { base: "1" }, { on })).toThrow(
      "exceptions depend on each other: synthetic.a -> synthetic.b -> synthetic.a",
    );
  });
});

describe("names", () => {
  it("of every object are plain names: constructor is an unknown fact like any other", () => {
    const set = setOf(expression("constructor", { constructor: "Decimal" }));
    expect(evaluate(set, "synthetic.expression", {}, { on })).toMatchObject({
      state: "incomplete",
      missing: ["constructor"],
    });
  });

  it("refuse __proto__, which no object can hold as a plain key", () => {
    expect(
      codes(
        synthetic(
          "synthetic.one",
          "params:\n  __proto__: { value: 10 %, origin: derived }\noutput:\n  result: __proto__\n",
        ),
      ),
    ).toEqual(["schema"]);
  });

  it("refuse the words the expression language reserves", () => {
    expect(codes(expression("true", { true: "Decimal" }))).toEqual(["schema"]);
    expect(codes(expression("a", { a: "Decimal", unknown: "Decimal" }))).toEqual(["schema"]);
    expect(
      codes(synthetic("synthetic.one", "params:\n  min: { value: 10 %, origin: derived }\n")),
    ).toEqual(["schema"]);
    expect(
      codes(
        synthetic(
          "synthetic.one",
          "facts:\n  base: { type: Decimal, from: recorded }\noutput:\n  round: base\n",
        ),
      ),
    ).toEqual(["schema"]);
  });

  it("refuse unknown as an enum member, since the text unknown is the unknown value", () => {
    expect(codes(expression("a == 'known'", { a: "Enum<known | unknown>" }))).toEqual(["type"]);
  });

  it("refuse a rounding rule for a name that is not an output", () => {
    expect(codes(synthetic("synthetic.one", "rounding: { nope: half_up to 0.01 }\n"))).toEqual([
      "schema",
    ]);
    expect(
      codes(synthetic("synthetic.one", "rounding: { constructor: half_up to 0.01 }\n")),
    ).toEqual(["schema"]);
  });
});

describe("expression text", () => {
  it("refuses a date-shaped text that is not a date instead of reading subtractions", () => {
    expect(codes(expression("2020-01-01-a", { a: "Integer" }))).toEqual(["syntax"]);
    expect(() => parseExpression("2015-01-015")).toThrow("not a date");
    expect(() => parseExpression("2015-11-12-a")).toThrow("not a date");
    expect(parseExpression("2015 - 11 - 12 - a")).toMatchObject({ op: "sub" });
  });

  it("refuses a number written with a leading zero", () => {
    expect(() => parseExpression("007 + a")).toThrow("unexpected");
    expect(parseExpression("0.07 + 0 + a")).toMatchObject({ op: "add" });
  });

  it("refuses an expression too long to be a clause's, before it exhausts the stack", () => {
    const nested = `${"(".repeat(20_000)}a${")".repeat(20_000)}`;
    expect(codes(expression(nested))).toEqual(["syntax"]);
    expect(codes(expression(`a${" + a".repeat(20_000)}`))).toEqual(["syntax"]);
  });
});

describe("trace", () => {
  it("carries the quote of a literal whose text differs from it by white space only", () => {
    const clause = synthetic(
      "synthetic.one",
      'params:\n  rate: { value: 10 %, origin: literal, text: "10  percent" }\noutput:\n  result: rate\n',
    );
    expect(codes(clause)).toEqual([]);
    const { params } = evaluate(setOf(clause), "synthetic.one", {}, { on }).trace;
    expect(params!.rate).toEqual({
      value: "10 %",
      origin: "literal",
      text: "10 percent",
      sources: [
        {
          ref: "synthetic-text@1",
          quote: "the allowance is 10 percent of the base, at most 500 units",
        },
      ],
    });
  });

  it("carries the clause's sources, so that a result without params still reaches a quote", () => {
    const set = setOf(
      synthetic(
        "synthetic.one",
        "sources:\n  - { ref: synthetic-text@1, quote: the result is the base, supports: [output] }\n",
      ),
    );
    expect(evaluate(set, "synthetic.one", { base: "5" }, { on }).trace.sources).toEqual([
      { ref: "synthetic-text@1", quote: "the result is the base", supports: ["output"] },
    ]);
  });
});

describe("exceptions that share a fact", () => {
  const general = synthetic("synthetic.general", "");
  const exception = (id: string, facts: string, condition: string) =>
    synthetic(
      id,
      `exception_of: synthetic.general
facts:
  base: { type: Decimal, from: recorded }
${facts}applies_if: ${condition}
output:
  result: base
`,
    );

  it("give it one type, in the clause and in every exception that can be in force with it", () => {
    const students = exception(
      "synthetic.students",
      '  status: { type: "Enum<student | retired>", from: recorded }\n',
      "status == 'student'",
    );
    const others = exception(
      "synthetic.others",
      '  status: { type: "Enum<student | other>", from: recorded }\n',
      "status == 'student'",
    );
    expect(codes(general, students, others)).toEqual(["type"]);
    expect(messages(general, students, others)[0]).toContain(
      "fact status is a Enum<student | other> here and a Enum<student | retired> in synthetic.students",
    );
    const money = synthetic(
      "synthetic.money",
      `exception_of: synthetic.general
facts:
  base: { type: "Money<EUR>", from: recorded }
  member: { type: Boolean, from: recorded }
applies_if: member
output:
  result: base
`,
    );
    expect(codes(general, money)).toEqual(["type"]);
  });

  it("are refused when their conditions read too many facts to be enumerated", () => {
    const flags = (from: number) => Array.from({ length: 7 }, (_, i) => `f${from + i}`);
    const many = (id: string, names: string[]) =>
      exception(
        id,
        names.map((n) => `  ${n}: { type: Boolean, from: recorded }\n`).join(""),
        names.join(" and "),
      );
    const set = [general, many("synthetic.first", flags(1)), many("synthetic.second", flags(8))];
    expect(codes(...set)).toEqual(["unordered-exceptions"]);
    expect(messages(...set)[0]).toContain("cannot be enumerated");
  });
});

describe("guards of the format", () => {
  it("refuse a clause without a source", () => {
    expect(codes(synthetic("synthetic.one", "sources: []\n"))).toEqual(["schema"]);
  });

  it("refuse a decision table with more combinations of inputs than can be enumerated", () => {
    const inputs = Array.from({ length: 14 }, (_, i) => `f${i + 1}`);
    const table = `id: synthetic.wide
kind: decision
title: Synthetic table with fourteen inputs
valid: { from: 2020-01-01 }
sources:
  - { ref: synthetic-text@1, quote: every parcel travels plain }
facts:
${inputs.map((n) => `  ${n}: { type: Boolean, from: recorded }\n`).join("")}hit_policy: unique
rows:
  - { id: any, source: synthetic-text@1, then: { service: plain } }
`;
    expect(codes(table)).toEqual(["decision-gap"]);
  });

  it("refuse a decision row that tests a name no fact has", () => {
    const table = `id: synthetic.narrow
kind: decision
title: Synthetic table with one input
valid: { from: 2020-01-01 }
sources:
  - { ref: synthetic-text@1, quote: every parcel travels plain }
facts:
  fragile: { type: Boolean, from: recorded }
hit_policy: unique
rows:
  - { id: any, source: synthetic-text@1, when: { constructor: mars }, then: { service: plain } }
`;
    expect(codes(table)).toEqual(["type"]);
  });
});
