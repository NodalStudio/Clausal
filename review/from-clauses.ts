// A clause set of RFC 0001 as the model of the page. Conditions and formulas are worded from the
// typed trees, and the finder's outcomes come from evaluate(): the page says what the rules do.

import { type Clause, domain, type Source as ClauseSource } from "../engine/clause.ts";
import { type ClauseSet, evaluate, type Facts } from "../engine/evaluate.ts";
import type { Node } from "../engine/typing.ts";
import type { Finder, Outcome, Rule, RulesPage, Source, Text, Topic } from "./model.ts";

/** Above this many combinations the topic has no finder. */
const MAX_CASES = 20_000;

/** `net_turnover` -> `Net turnover`; a member of an enum reads the same way. */
export const words = (name: string): string => name.replace(/[_.-]/g, " ").trim();
const title = (name: string): string => {
  const w = words(name);
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const wordValue = (value: string): string =>
  value === "true" ? "yes" : value === "false" ? "no" : words(value);

/** A version of an article of the BOE: its name, and the text in force from that date. */
export function describeRef(ref: string): { label: string; url?: string; language?: string } {
  const m = /^es-boe-(boe-a-\d{4}-\d+)-([a-z0-9-]+)@(\d{4})-(\d{2})-(\d{2})$/.exec(ref);
  if (!m) return { label: ref };
  const [, act, block, y, mo, d] = m as unknown as [string, string, string, string, string, string];
  const article = /^a(\d+)$/.exec(block);
  return {
    label: `${act.toUpperCase()}, ${article ? `article ${article[1]}` : block}, version of ${y}-${mo}-${d}`,
    url: `https://www.boe.es/buscar/act.php?id=${act.toUpperCase()}&p=${y}${mo}${d}&tn=1#${block}`,
    language: "es",
  };
}

const source = (s: ClauseSource, marks: string[]): Source => ({
  ...describeRef(s.ref),
  quote: s.quote,
  ...(marks.length > 0 && { marks: marks.filter((m) => s.quote.includes(m)) }),
});

const INFIX: Partial<Record<Node["op"], string>> = {
  add: "+",
  sub: "−",
  mul: "×",
  div: "÷",
  lt: "is less than",
  le: "is at most",
  gt: "is more than",
  ge: "is at least",
  eq: "is",
  ne: "is not",
  and: "and",
  or: "or",
};
const ROUNDING: Record<string, string> = {
  half_up: "to the nearest",
  half_even: "to the nearest even",
  down: "down to",
  up: "up to",
};

/** An expression in words. A param is shown by its value, marked when the law spells it. */
export function wording(node: Node, clause: Clause, nested = false): Text {
  if (node.op === "lit") return [wordValue(node.value)];
  if (node.op === "ref") {
    const dot = node.ref.indexOf(".");
    const name = node.ref.slice(dot + 1);
    if (!node.ref.startsWith("params.")) return [words(name)];
    const param = clause.params[name]!;
    return [param.text ? { mark: param.value } : param.value];
  }
  // round and not put their operand apart already.
  const args = node.args.map((a) => wording(a, clause, node.op !== "round" && node.op !== "not"));
  const join = (word: string): Text => args.flatMap((a, i) => (i === 0 ? a : [` ${word} `, ...a]));
  if (node.op === "round") return [...args[0]!, `, rounded ${ROUNDING[node.mode]} ${node.step}`];
  if (node.op === "min" || node.op === "max")
    return [`the ${node.op === "min" ? "lower" : "higher"} of `, ...join("and")];
  if (node.op === "neg") return ["−", ...args[0]!];
  if (node.op === "not") return ["not (", ...args[0]!, ")"];
  const text = join(INFIX[node.op]!);
  return nested ? ["(", ...text, ")"] : text;
}

const supporting = (clause: Clause, targets: string[]): ClauseSource[] => {
  const found = clause.sources.filter((s) => s.supports?.some((t) => targets.includes(t)));
  return found.length > 0 ? found : clause.sources;
};

function rules(clause: Clause): Rule[] {
  if (clause.rows)
    return clause.rows.map((row) => {
      const declared = clause.sources.filter((s) => s.supports?.includes(`rows.${row.id}`));
      const cited = clause.sources.filter((s) => s.ref === row.source);
      return {
        id: row.id,
        title: title(row.id),
        when: Object.entries(row.when).map(([input, accepts]) => ({
          label: title(input),
          values: accepts.map(wordValue),
          input,
          accepts,
        })),
        gives: Object.entries(row.then).map(([name, value]) => ({
          label: title(name),
          value: [wordValue(value)],
        })),
        sources: (declared.length > 0 ? declared : cited).map((s) => source(s, [])),
      };
    });
  const marks = Object.values(clause.params).flatMap((p) => (p.text ? [p.text] : []));
  const gives =
    clause.kind === "parameter"
      ? Object.entries(clause.params).map(([name, p]) => ({
          label: title(name),
          value: [p.text ? { mark: p.value } : p.value] as Text,
        }))
      : Object.entries(clause.output).map(([name, node]) => ({
          label: title(name),
          value: wording(node, clause),
        }));
  const targets = [
    "output",
    ...Object.keys(clause.output).map((n) => `output.${n}`),
    ...Object.keys(clause.params).map((n) => `params.${n}`),
  ];
  return [
    {
      id: clause.kind === "parameter" ? "value" : "calculation",
      title: clause.kind === "parameter" ? "Value" : "Calculation",
      when: [],
      gives,
      sources: supporting(clause, targets).map((s) => source(s, marks)),
    },
  ];
}

function finder(set: ClauseSet, clause: Clause): Finder | undefined {
  if (clause.kind !== "decision") return undefined;
  const inputs = Object.entries(clause.facts).map(([name, fact]) => ({
    name,
    question: title(name),
    options: domain(fact.type)!.map((value) => ({ value, label: title(wordValue(value)) })),
  }));
  let cases: Facts[] = [{}];
  for (const input of inputs) {
    if (cases.length * (input.options.length + 1) > MAX_CASES) return undefined;
    cases = cases.flatMap((given) => [
      given,
      ...input.options.map((o) => ({ ...given, [input.name]: o.value })),
    ]);
  }
  const outcomes: Outcome[] = [];
  const seen = new Map<string, number>();
  const table = cases.map((given) => {
    const result = evaluate(set, clause.lineage, given, { on: clause.valid.from });
    // An exception that takes over is another topic of the page: this one does not decide the case.
    const outcome: Outcome =
      result.state === "resolved"
        ? result.trace.row
          ? { state: "resolved", rule: result.trace.row.id }
          : { state: "not_applicable" }
        : result.state === "incomplete"
          ? { state: "incomplete", missing: result.missing ?? [] }
          : { state: result.state };
    const key = JSON.stringify(outcome);
    if (!seen.has(key)) seen.set(key, outcomes.push(outcome) - 1);
    return seen.get(key)!;
  });
  return { inputs, outcomes, table };
}

function topic(set: ClauseSet, clause: Clause): Topic {
  const others = set.clauses.filter((c) => c.lineage === clause.lineage && c.id !== clause.id);
  const find = finder(set, clause);
  return {
    id: clause.id,
    title: clause.title,
    ...(clause.plain?.en && { plain: clause.plain.en }),
    ...clause.valid,
    versions: others.map((c) => ({ id: c.id, from: c.valid.from })),
    ...(clause.applies_if && {
      condition: {
        text: wording(clause.applies_if, clause),
        sources: supporting(clause, ["applies_if"]).map((s) => source(s, [])),
      },
    }),
    ...(find && { finder: find }),
    rules: rules(clause),
    examples: clause.examples.map((e) => ({
      given: Object.entries(e.given).map(([name, value]) => ({
        label: title(name),
        value: wordValue(value),
      })),
      ...(e.on && { on: e.on }),
      result:
        typeof e.expect === "string"
          ? title(e.expect)
          : Object.entries(e.expect)
              .map(([name, value]) => `${title(name)}: ${wordValue(value)}`)
              .join(", "),
    })),
  };
}

export function pageOf(set: ClauseSet, title: string, intro?: string): RulesPage {
  return {
    title,
    ...(intro && { intro }),
    language: "en-GB",
    topics: set.clauses.map((c) => topic(set, c)),
  };
}
