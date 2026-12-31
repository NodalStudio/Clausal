// Every clause of the examples: the checks pass, and each example runs as its own test.

import { describe, expect, it } from "vitest";
import { check, runExample } from "../check.ts";
import { evaluate } from "../evaluate.ts";
import { readClauseFiles } from "../loader.ts";

const report = check(readClauseFiles("examples"));

describe("examples", () => {
  it("pass every check", () => {
    expect(report.issues).toEqual([]);
    expect(report.set.clauses.length).toBeGreaterThan(0);
  });

  for (const clause of report.set.clauses) {
    describe(clause.id, () => {
      it("has examples", () => {
        expect(clause.examples.length).toBeGreaterThan(0);
      });
      it.each(clause.examples.map((example, i) => [i + 1, example] as const))(
        "example %i",
        (_, example) => {
          expect(runExample(report.set, clause, example)).toBeNull();
        },
      );
    });
  }
});

describe("es.cit.client-entertainment.cap", () => {
  const facts = { entertainment: "1500.00 EUR", net_turnover: "100000.00 EUR" };
  const on = (day: string) =>
    evaluate(report.set, "es.cit.client-entertainment.cap", facts, { on: day });

  it("applies by the start of the tax period, from the first period the law covers", () => {
    expect(on("2015-01-01").trace.anchor).toBe("period.start");
    expect(on("2015-01-01").state).toBe("resolved");
    // A period from 2014-07-01 to 2015-06-30 started before the law applies.
    expect(on("2014-07-01").state).toBe("unsupported");
  });

  it("traces its rate to the article version in force on its first day, and its dates to the provision that sets them", () => {
    const { trace } = on("2015-06-30");
    expect(trace.params!.rate!.sources.map((s) => s.ref)).toEqual([
      "es-boe-boe-a-2014-12328-a15@2015-01-01",
    ]);
    expect(trace.sources!.filter((s) => s.supports?.includes("anchor")).map((s) => s.ref)).toEqual([
      "es-boe-boe-a-2014-12328-dfduodecima@2015-01-01",
    ]);
  });
});
