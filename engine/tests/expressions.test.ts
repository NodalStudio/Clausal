import { describe, expect, it } from "vitest";
import { parseClause } from "../clause.ts";
import { evaluate, type Facts } from "../evaluate.ts";
import { parseExpression } from "../expr.ts";
import { expression, setOf } from "./helpers.ts";

const types = {
  a: "Money<EUR>",
  b: "Money<EUR>",
  usd: "Money<USD>",
  r: "Ratio",
  n: "Integer",
  d: "Decimal",
  p: "Boolean",
  q: "Boolean",
  day: "LocalDate",
  colour: "Enum<red | green>",
};

function run(output: string, facts: Facts = {}): string | undefined {
  const result = evaluate(setOf(expression(output, types)), "synthetic.expression", facts, {
    on: "2020-01-01",
  });
  return result.value?.result ?? `${result.state}: ${result.missing?.join(", ")}`;
}

const error = (output: string): string => {
  try {
    parseClause(expression(output, types));
  } catch (e) {
    return (e as Error).message;
  }
  return "loaded";
};

describe("parser", () => {
  it("gives a plain tree that follows precedence", () => {
    expect(parseExpression("a + b * 2 < c or not d and e")).toMatchInlineSnapshot(`
      {
        "args": [
          {
            "args": [
              {
                "args": [
                  {
                    "name": "a",
                    "op": "name",
                  },
                  {
                    "args": [
                      {
                        "name": "b",
                        "op": "name",
                      },
                      {
                        "op": "lit",
                        "text": "2",
                      },
                    ],
                    "op": "mul",
                  },
                ],
                "op": "add",
              },
              {
                "name": "c",
                "op": "name",
              },
            ],
            "op": "lt",
          },
          {
            "args": [
              {
                "args": [
                  {
                    "name": "d",
                    "op": "name",
                  },
                ],
                "op": "not",
              },
              {
                "name": "e",
                "op": "name",
              },
            ],
            "op": "and",
          },
        ],
        "op": "or",
      }
    `);
  });

  it("reads typed literals", () => {
    expect(parseExpression("round(x - 0.50 EUR, half_up, 0.01 EUR)")).toEqual({
      op: "round",
      mode: "half_up",
      step: "0.01 EUR",
      args: [
        {
          op: "sub",
          args: [
            { op: "name", name: "x" },
            { op: "lit", text: "0.50 EUR" },
          ],
        },
      ],
    });
    expect(parseExpression("day >= 2015-01-01")).toEqual({
      op: "ge",
      args: [
        { op: "name", name: "day" },
        { op: "lit", text: "2015-01-01" },
      ],
    });
    expect(parseExpression("1 % * 2")).toEqual({
      op: "mul",
      args: [
        { op: "lit", text: "1 %" },
        { op: "lit", text: "2" },
      ],
    });
  });

  it.each([
    "a +",
    "a b",
    "(a",
    "a < b < c",
    "min(a)",
    "round(a, nearest, 1)",
    "round(a, half_up, b)",
    "a ? b",
    "f(a)",
    "A + 1",
    "a and",
  ])("refuses %s", (text) => {
    expect(() => parseExpression(text)).toThrow(/expected|unexpected/);
  });
});

describe("types, checked when the clause is loaded", () => {
  it.each([
    ["a + usd", "cannot apply + to Money<EUR> and Money<USD>"],
    ["a < r", "cannot apply < to Money<EUR> and Ratio"],
    ["a + 1", "cannot apply + to Money<EUR> and Integer"],
    ["a * b", "cannot apply * to Money<EUR> and Money<EUR>"],
    ["n / a", "cannot apply / to Integer and Money<EUR>"],
    ["p + 1", "cannot apply + to Boolean and Integer"],
    ["a and p", "cannot apply and to Money<EUR> and Boolean"],
    ["not a", "cannot apply not to Money<EUR>"],
    ["min(a, usd)", "cannot apply min to Money<EUR> and Money<USD>"],
    ["day < 3", "cannot apply < to LocalDate and Integer"],
    ["colour == 'blue'", "cannot apply == to Enum<red | green> and Enum<blue>"],
    ["p < q", "cannot apply < to Boolean and Boolean"],
    ["round(a, half_up, 0.01)", 'cannot round Money<EUR> to "0.01"'],
    ["round(a, half_up, 0.00 EUR)", "must be positive"],
    ["a + missing", 'unknown name "missing"'],
  ])("refuses %s", (output, message) => {
    expect(error(output)).toContain(message);
  });

  it("refuses a division that may be inexact and is not rounded", () => {
    expect(error("a / n")).toContain("a division must be exact or explicitly rounded");
    expect(error("a / 3")).toContain("a division must be exact or explicitly rounded");
    expect(error("round(a / n + a, half_up, 0.01 EUR)")).toContain(
      "a division must be exact or explicitly rounded",
    );
    expect(error("a / 0")).toContain("a division must be exact or explicitly rounded");
    expect(error("a / 4")).toBe("loaded");
    expect(error("round(a / n, half_up, 0.01 EUR)")).toBe("loaded");
  });
});

describe("operators", () => {
  it("computes on exact values", () => {
    expect(run("a * r", { a: "100000.00 EUR", r: "1 %" })).toBe("1000.0000 EUR");
    expect(run("a * r", { a: "100000.00 EUR", r: "0.01" })).toBe("1000.0000 EUR");
    expect(run("a - b", { a: "1.10 EUR", b: "2.20 EUR" })).toBe("-1.10 EUR");
    expect(run("-a / 4", { a: "10.00 EUR" })).toBe("-2.50 EUR");
    expect(run("n * 3 + 1", { n: "4" })).toBe("13");
    expect(run("n + d", { n: "4", d: "0.5" })).toBe("4.5");
    expect(run("min(a, b, 3.00 EUR)", { a: "5.00 EUR", b: "4.00 EUR" })).toBe("3.00 EUR");
    expect(run("max(a, b)", { a: "5.00 EUR", b: "4.00 EUR" })).toBe("5.00 EUR");
  });

  it("rounds only when asked, from the exact quotient", () => {
    expect(run("round(a / n, half_up, 0.01 EUR)", { a: "100.00 EUR", n: "3" })).toBe("33.33 EUR");
    expect(run("round(a / b, half_up, 0.01 %)", { a: "1.00 EUR", b: "3.00 EUR" })).toBe("33.33 %");
    expect(run("round(a, down, 1 EUR)", { a: "19.99 EUR" })).toBe("19 EUR");
    expect(() => run("round(a / n, half_up, 0.01 EUR)", { a: "1.00 EUR", n: "0" })).toThrow(
      "division by zero",
    );
  });

  it("compares numbers, dates, booleans and enum members", () => {
    expect(run("a <= b", { a: "1.00 EUR", b: "1.0 EUR" })).toBe("true");
    expect(run("a != b", { a: "1.00 EUR", b: "1.0 EUR" })).toBe("false");
    expect(run("day < 2015-01-01", { day: "2014-12-31" })).toBe("true");
    expect(run("day >= 2015-01-01", { day: "2014-12-31" })).toBe("false");
    expect(run("colour == 'red'", { colour: "red" })).toBe("true");
    expect(run("p == q", { p: "true", q: "false" })).toBe("false");
  });

  it("follows three-valued logic", () => {
    expect(run("p and q", { p: "false" })).toBe("false");
    expect(run("p and q", { q: "false" })).toBe("false");
    expect(run("p and q", { p: "true" })).toBe("incomplete: q");
    expect(run("p or q", { p: "true" })).toBe("true");
    expect(run("p or q", { p: "false" })).toBe("incomplete: q");
    expect(run("p or q", {})).toBe("incomplete: p, q");
    expect(run("not p", {})).toBe("incomplete: p");
    expect(run("not p", { p: "false" })).toBe("true");
  });

  it("keeps unknown unknown through arithmetic and comparison, and names what is missing", () => {
    expect(run("a + b", { a: "1.00 EUR" })).toBe("incomplete: b");
    expect(run("a * 0", {})).toBe("incomplete: a");
    expect(run("min(a, b) > 1.00 EUR", { a: "unknown", b: "2.00 EUR" })).toBe("incomplete: a");
    expect(run("p or a > b", { p: "true" })).toBe("true");
  });

  it("refuses a fact of the wrong type", () => {
    expect(() => run("a + b", { a: "1.00 USD" })).toThrow('fact a: "1.00 USD" is not a Money<EUR>');
    expect(() => run("colour == 'red'", { colour: "blue" })).toThrow(
      "is not one of Enum<red | green>",
    );
    expect(() => run("day < 2015-01-01", { day: "2015-02-30" })).toThrow("is not a LocalDate");
  });
});
