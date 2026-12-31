// The page of the rules: worded from the clauses, with outcomes that are the engine's own.

import { describe, expect, it } from "vitest";
import { check } from "../../engine/check.ts";
import { evaluate, type Facts } from "../../engine/evaluate.ts";
import { readClauseFiles } from "../../engine/loader.ts";
import { setOf, synthetic } from "../../engine/tests/helpers.ts";
import { describeRef, pageOf } from "../from-clauses.ts";
import type { Finder, RulesPage, Text } from "../model.ts";
import { renderPage } from "../render.ts";

const { set } = check(readClauseFiles("examples"));
const page = pageOf(set, "Rules");
const topicOf = (p: RulesPage, id: string) => p.topics.find((t) => t.id === id)!;
const plain = (t: Text) => t.map((p) => (typeof p === "string" ? p : p.mark)).join("");

/** What the page looks up for a set of answers, as review/page.js does. */
function lookUp(finder: Finder, answers: Facts) {
  const index = finder.inputs.reduce(
    (i, input) =>
      i * (input.options.length + 1) +
      1 +
      input.options.findIndex((o) => o.value === answers[input.name]),
    0,
  );
  return finder.outcomes[finder.table[index]!]!;
}

describe("a calculation", () => {
  const [rule] = topicOf(page, "es.cit.client-entertainment.cap").rules;

  it("is worded from its expressions", () => {
    expect(rule!.gives.map((g) => [g.label, plain(g.value)])).toEqual([
      ["Cap", "net turnover × 1 %"],
      ["Deductible", "the lower of entertainment and cap"],
      ["Excess", "entertainment − deductible"],
    ]);
  });

  it("marks a legal value in the rule and in the words of the law", () => {
    expect(rule!.gives[0]!.value).toContainEqual({ mark: "1 %" });
    expect(rule!.sources[0]!.marks).toEqual(["1 por ciento"]);
    const html = renderPage(page);
    expect(html).toContain("<mark>1 %</mark>");
    expect(html).toContain("<mark>1 por ciento</mark>");
  });

  it("keeps the order of operations and the rounding", () => {
    const set = setOf(
      synthetic(
        "a.b",
        `{ facts: { x: { type: Decimal, from: recorded }, y: { type: Decimal, from: recorded } },
           output: { z: "(x + y) * 2" }, rounding: { z: "half_up to 0.01" }, applies_if: "x > 3 and not (y == 2)" }`,
      ),
    );
    const topic = pageOf(set, "t").topics[0]!;
    expect(plain(topic.rules[0]!.gives[0]!.value)).toBe("(x + y) × 2, rounded to the nearest 0.01");
    expect(plain(topic.condition!.text)).toBe("(x is more than 3) and not (y is 2)");
  });
});

describe("the finder", () => {
  const id = "es.vat.input.vehicle-presumption";
  const { finder } = topicOf(page, id);
  const [vehicle, use] = finder!.inputs;

  it("gives the engine's outcome for every combination of answers", () => {
    const options = (i: typeof vehicle) => [undefined, ...i!.options.map((o) => o.value)];
    let compared = 0;
    for (const v of options(vehicle))
      for (const u of options(use)) {
        const given = { ...(v && { vehicle: v }), ...(u && { use: u }) };
        const result = evaluate(set, id, given, { on: "1998-01-01" });
        const outcome = lookUp(finder!, given);
        expect(outcome.state).toBe(result.state);
        if (outcome.state === "resolved") expect(outcome.rule).toBe(result.trace.row!.id);
        if (outcome.state === "incomplete") expect(outcome.missing).toEqual(result.missing);
        compared += 1;
      }
    expect(compared).toBe(finder!.table.length);
  });

  it("is left out of a table with too many combinations", () => {
    const inputs = Array.from({ length: 9 }, (_, i) => `f${i}: { type: Boolean, from: recorded }`);
    const set = setOf(
      synthetic(
        "a.b",
        `{ kind: decision, facts: { ${inputs.join(", ")} },
           rows: [{ id: all, source: synthetic-text@1, when: {}, then: { ok: true } }] }`,
      ),
    );
    expect(pageOf(set, "t").topics[0]!.finder).toBeDefined();
    const wide = Array.from({ length: 10 }, (_, i) => `f${i}: { type: Boolean, from: recorded }`);
    const tooWide = setOf(
      synthetic(
        "a.b",
        `{ kind: decision, facts: { ${wide.join(", ")} },
           rows: [{ id: all, source: synthetic-text@1, when: {}, then: { ok: true } }] }`,
      ),
    );
    expect(pageOf(tooWide, "t").topics[0]!.finder).toBeUndefined();
  });
});

describe("the document", () => {
  it("links the version of the article that was read", () => {
    expect(describeRef("es-boe-boe-a-1992-28740-a95@1998-01-01")).toEqual({
      label: "BOE-A-1992-28740, article 95, version of 1998-01-01",
      url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740&p=19980101&tn=1#a95",
      language: "es",
    });
    expect(describeRef("synthetic-text@1")).toEqual({ label: "synthetic-text@1" });
  });

  it("links the versions of a topic to each other", () => {
    const set = setOf(
      synthetic("a.b", "{ valid: { from: 2020-01-01, to: 2021-01-01 } }"),
      synthetic("a.b@2021-01-01", "{ valid: { from: 2021-01-01 } }"),
    );
    const html = renderPage(pageOf(set, "t"));
    expect(html).toContain('<a href="#a.b@2021-01-01">1 January 2021</a>');
    expect(html).toContain('<a href="#a.b@2021-01-01" aria-current="true">');
  });

  it("escapes what the rules hold, in the markup and in the data", () => {
    const html = renderPage({
      title: "</title><script>x</script>",
      language: "en",
      topics: [
        {
          id: "t",
          title: '"><img src=x>',
          from: "2020-01-01",
          examples: [],
          rules: [
            {
              id: "r",
              title: "</script><b>",
              when: [],
              gives: [{ label: "a", value: [{ mark: "<i>" }] }],
              sources: [{ label: "s", quote: "a < b & c", marks: ["a < b"] }],
            },
          ],
          finder: { inputs: [], outcomes: [{ state: "unsupported" }], table: [0] },
        },
      ],
    });
    expect(html).not.toContain("<script>x</script>");
    expect(html).not.toContain("<img src=x>");
    expect(html).not.toContain("</script><b>");
    expect(html).toContain("<mark>a &lt; b</mark> &amp; c");
  });

  it("asks nothing of the network", () => {
    const html = renderPage(page);
    expect(html).not.toMatch(/<(script|img|link|iframe)[^>]+(src|href)=/);
    expect(html.match(/url\((?!data:)/g)).toBeNull();
  });
});
