// Every clause of every pack: the checks pass, and each example runs as its own test.

import { describe, expect, it } from "vitest";
import { check, runExample } from "../check.ts";
import { readClauseFiles } from "../loader.ts";

const report = check(readClauseFiles("packs"));

describe("packs", () => {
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
