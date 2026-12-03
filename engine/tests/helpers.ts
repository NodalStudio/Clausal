// Synthetic clauses for the engine's own tests: invented rules and round figures, no legal text.

import { check } from "../check.ts";
import { parseClause } from "../clause.ts";
import type { ClauseSet } from "../evaluate.ts";
import { parse, stringify } from "yaml";

/**
 * A synthetic calculation; the keys of `extra` (YAML text) replace or add to it. Without an
 * `output` or a `kind` of its own it returns its one fact, `base`.
 */
export function synthetic(id: string, extra: string, from = "2020-01-01"): string {
  const over = (parse(extra, { schema: "failsafe" }) ?? {}) as Record<string, unknown>;
  const body =
    "output" in over || "kind" in over
      ? {}
      : { facts: { base: { type: "Decimal", from: "recorded" } }, output: { result: "base" } };
  return stringify({
    id,
    kind: "calculation",
    title: `Synthetic clause ${id}`,
    valid: { from },
    sources: [
      {
        ref: "synthetic-text@1",
        quote: "the allowance is 10 percent of the base, at most 500 units",
      },
    ],
    ...body,
    ...over,
  });
}

export function setOf(...texts: string[]): ClauseSet {
  return { clauses: texts.map(parseClause) };
}

export function codes(...texts: string[]): string[] {
  return check(texts.map((text, i) => ({ file: `clause-${i + 1}.yaml`, text }))).issues.map(
    (i) => i.code,
  );
}

/** The outputs of a one-clause calculation over facts `a` and `b` of the given types. */
export function expression(
  output: string,
  types: Record<string, string> = { a: "Decimal", b: "Decimal" },
): string {
  const facts = Object.entries(types).map(
    ([name, type]) => `  ${name}: { type: "${type}", from: recorded }`,
  );
  return synthetic(
    "synthetic.expression",
    `facts:\n${facts.join("\n")}\noutput:\n  result: ${output}\n`,
  );
}
