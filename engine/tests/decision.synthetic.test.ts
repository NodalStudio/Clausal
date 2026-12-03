// The decision kind proved on a SYNTHETIC table: an invented parcel tariff, no legal content.

import { describe, expect, it } from "vitest";
import { check } from "../check.ts";
import { evaluate } from "../evaluate.ts";
import { codes, setOf } from "./helpers.ts";

const table = (rows: string, extra = ""): string => `id: synthetic.parcel.tariff
kind: decision
title: Synthetic parcel tariff, by destination and fragility
valid: { from: 2020-01-01 }
sources:
  - ref: synthetic-tariff@1
    quote: parcels sent abroad travel insured; fragile parcels at home travel padded
facts:
  destination: { type: "Enum<home | abroad>", from: recorded }
  fragile: { type: Boolean, from: qualified }
hit_policy: unique
rows:
${rows}${extra}`;

const row = (id: string, when: string, then: string): string =>
  `  - { id: ${id}, source: synthetic-tariff@1, when: ${when}, then: ${then} }\n`;

const complete =
  row("abroad", "{ destination: abroad }", "{ service: insured, surcharge: 4.00 EUR }") +
  row(
    "home-fragile",
    "{ destination: home, fragile: true }",
    "{ service: padded, surcharge: 1.50 EUR }",
  ) +
  row(
    "home-plain",
    "{ destination: home, fragile: false }",
    "{ service: plain, surcharge: 0.00 EUR }",
  );

describe("decision (synthetic table)", () => {
  const set = setOf(table(complete));
  const decide = (facts: Record<string, string>) =>
    evaluate(set, "synthetic.parcel.tariff", facts, { on: "2024-01-01" });

  it("resolves to the one row that matches, with its id and source in the trace", () => {
    const result = decide({ destination: "home", fragile: "true" });
    expect(result.state).toBe("resolved");
    expect(result.value).toEqual({ service: "padded", surcharge: "1.50 EUR" });
    expect(result.trace.row).toMatchObject({
      id: "home-fragile",
      source: { ref: "synthetic-tariff@1" },
    });
  });

  it("does not need an input no remaining row tests", () => {
    expect(decide({ destination: "abroad" }).value).toEqual({
      service: "insured",
      surcharge: "4.00 EUR",
    });
  });

  it("is incomplete when the missing input decides between rows", () => {
    expect(decide({ destination: "home" })).toMatchObject({
      state: "incomplete",
      missing: ["fragile"],
    });
    expect(decide({})).toMatchObject({ state: "incomplete", missing: ["destination", "fragile"] });
  });

  it("passes the checks when every combination matches exactly one row", () => {
    expect(codes(table(complete))).toEqual([]);
  });

  it("is refused when a combination of inputs matches no row", () => {
    const gapped = table(complete.split("\n").slice(0, 2).join("\n") + "\n");
    const report = check([{ file: "table.yaml", text: gapped }]);
    expect(report.issues.map((i) => i.code)).toEqual(["decision-gap"]);
    expect(report.issues[0]!.message).toBe("no row matches destination=home, fragile=false");
    expect(
      evaluate(
        report.set,
        "synthetic.parcel.tariff",
        { destination: "home", fragile: "false" },
        { on: "2024-01-01" },
      ).state,
    ).toBe("unsupported");
  });

  it("is refused when a combination of inputs matches more than one row", () => {
    const doubled = table(
      complete +
        row("all-fragile", "{ fragile: true }", "{ service: padded, surcharge: 2.00 EUR }"),
    );
    const report = check([{ file: "table.yaml", text: doubled }]);
    expect(report.issues.map((i) => i.code)).toEqual(["decision-overlap"]);
    expect(report.issues[0]!.message).toBe(
      "more than one row matches destination=home, fragile=true; destination=abroad, fragile=true",
    );
    expect(
      evaluate(
        report.set,
        "synthetic.parcel.tariff",
        { destination: "home", fragile: "true" },
        { on: "2024-01-01" },
      ).state,
    ).toBe("conflict");
  });

  it("accepts a list of values in a condition", () => {
    const merged = table(row("any", "{ destination: [home, abroad] }", "{ service: plain }"));
    expect(codes(merged)).toEqual([]);
  });

  it.each([
    ["an input that cannot be enumerated", table(complete).replace("Boolean", "Decimal"), "type"],
    [
      "a condition outside the input's domain",
      table(row("r", "{ destination: mars }", "{ service: plain }")),
      "type",
    ],
    [
      "a condition on an undeclared input",
      table(row("r", "{ weight: heavy }", "{ service: plain }")),
      "type",
    ],
    [
      "rows that do not give the same outputs",
      table(complete + row("r", "{}", "{ service: plain }")),
      "type",
    ],
    [
      "an output that changes type between rows",
      table(complete + row("r", "{}", "{ service: plain, surcharge: none }")),
      "type",
    ],
    [
      "a row whose source is not one of the clause's",
      table(complete).replace("source: synthetic-tariff@1", "source: elsewhere@1"),
      "schema",
    ],
    [
      "a row without a source",
      table("  - { id: r, when: {}, then: { service: plain } }\n"),
      "schema",
    ],
    ["two rows with one id", table(complete + complete), "schema"],
    ["another hit policy", table(complete).replace("unique", "first"), "schema"],
  ])("refuses %s", (_, text, code) => {
    expect(codes(text)).toEqual([code]);
  });

  it("runs its examples through evaluate()", () => {
    const examples = `examples:
  - given: { destination: abroad, fragile: false }
    expect: { service: insured, surcharge: 4.00 EUR }
  - given: { destination: home }
    expect: incomplete
`;
    expect(codes(table(complete, examples))).toEqual([]);
    expect(codes(table(complete, examples.replace("insured", "padded")))).toEqual([
      "example-failed",
    ]);
  });
});
