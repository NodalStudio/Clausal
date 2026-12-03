// Evaluation: a clause set, a clause id, facts and a date in; a state, a value and a trace out.
// Pure: no clock, no I/O. Unknown is a value of its own and follows three-valued logic.

import { add, cmp, type Dec, divExact, divRound, mul, neg, ONE, sub } from "./decimal.ts";
import { type Clause, type Source, sourcesOf } from "./clause.ts";
import type { Node } from "./typing.ts";
import {
  ClausalError,
  formatValue,
  isLocalDate,
  parseLiteral,
  readValue,
  type Runtime,
  typeName,
  UNKNOWN,
} from "./values.ts";

export type State = "resolved" | "not_applicable" | "incomplete" | "conflict" | "unsupported";
export type Facts = Record<string, string>;

/** An expression tree with the value each node took. */
export type TraceNode = {
  op: string;
  type: string;
  value: string;
  ref?: string;
  mode?: string;
  step?: string;
  args?: TraceNode[];
};

export type Trace = {
  clause: string;
  on: string;
  state: State;
  /** Why a known clause gave no value: no revision covers the date, or its condition is false. */
  reason?: "outside_validity" | "applies_if";
  hash?: string;
  anchor?: string;
  /** Every source of the clause, with what each declares it supports. */
  sources?: Source[];
  applies_if?: TraceNode;
  outputs?: { name: string; value: string; expr: TraceNode }[];
  /** Decision: the row that matched. */
  row?: {
    id: string;
    source: { ref: string; quote: string };
    when: Record<string, string[]>;
    then: Record<string, string>;
  };
  params?: Record<
    string,
    { value: string; origin: string; text?: string; sources: { ref: string; quote: string }[] }
  >;
  facts?: Record<string, { value: string; type: string; from: string }>;
  /** Every exception of this clause in force on the date, with what its condition gave. */
  exceptions?: { clause: string; applies: "true" | "false" | "unknown" }[];
  /** The exception that replaced this clause. */
  replaced_by?: Trace;
};

export type Result = {
  state: State;
  value?: Record<string, string>;
  missing?: string[];
  trace: Trace;
};

export type ClauseSet = { clauses: Clause[] };

type Env = Map<string, Runtime>;
type Evaluated = { value: Runtime; missing: string[]; trace: TraceNode };

const inForce = (c: Clause, on: string): boolean =>
  c.valid.from <= on && (c.valid.to === undefined || on < c.valid.to);
const union = (lists: string[][]): string[] => [...new Set(lists.flat())].sort();

export function evaluate(
  set: ClauseSet,
  id: string,
  facts: Facts,
  options: { on: string },
): Result {
  const on = options.on;
  if (!isLocalDate(on)) throw new ClausalError("type", `"${on}" is not a date (YYYY-MM-DD)`);
  const revisions = set.clauses.filter((c) => c.lineage === id);
  if (revisions.length === 0)
    return { state: "unsupported", trace: { clause: id, on, state: "unsupported" } };
  const current = revisions.filter((c) => inForce(c, on));
  // No revision in force is the absence of a clause for that date, never "does not concern".
  if (current.length === 0) {
    return {
      state: "unsupported",
      trace: { clause: id, on, state: "unsupported", reason: "outside_validity" },
    };
  }
  if (current.length > 1) {
    return { state: "conflict", trace: { clause: id, on, state: "conflict" } };
  }
  return evaluateClause(set, current[0]!, facts, on, []);
}

/** The text given for a fact; unknown when it is not given. Only own keys of `facts` count. */
function given(facts: Facts, name: string): string {
  if (!Object.hasOwn(facts, name)) return UNKNOWN;
  const text: unknown = facts[name];
  if (typeof text !== "string")
    throw new ClausalError("type", `fact ${name} must be given as text, not as a ${typeof text}`);
  return text;
}

/** `path` holds the lineages already replaced by an exception on the way to this clause. */
function evaluateClause(
  set: ClauseSet,
  clause: Clause,
  facts: Facts,
  on: string,
  path: string[],
): Result {
  if (path.includes(clause.lineage))
    throw new ClausalError(
      "cycle",
      `exceptions depend on each other: ${[...path, clause.lineage].join(" -> ")}`,
    );
  const env: Env = new Map();
  const trace: Trace = { clause: clause.id, on, state: "resolved", hash: clause.hash };
  if (clause.anchor) trace.anchor = clause.anchor;
  trace.sources = clause.sources;
  const done = (state: State, rest: Omit<Result, "state" | "trace"> = {}): Result => {
    trace.state = state;
    return { state, ...rest, trace };
  };

  if (Object.keys(clause.params).length > 0) trace.params = {};
  for (const [name, p] of Object.entries(clause.params)) {
    env.set(`params.${name}`, parseLiteral(p.value)!.value);
    const text = p.text;
    const quoted = sourcesOf(clause, `params.${name}`).filter(
      (s) => text === undefined || s.quote.includes(text),
    );
    trace.params![name] = {
      value: p.value,
      origin: p.origin,
      ...(p.text && { text: p.text }),
      sources: quoted.map((s) => ({ ref: s.ref, quote: s.quote })),
    };
  }
  if (Object.keys(clause.facts).length > 0) trace.facts = {};
  for (const [name, f] of Object.entries(clause.facts)) {
    const value = readValue(given(facts, name), f.type, `fact ${name}`);
    env.set(`facts.${name}`, value);
    trace.facts![name] = {
      value: formatValue(value, f.type),
      type: typeName(f.type),
      from: f.from,
    };
  }

  if (clause.applies_if) {
    const applies = evaluateNode(clause.applies_if, env);
    trace.applies_if = applies.trace;
    if (applies.value === null) return done("incomplete", { missing: applies.missing });
    if (applies.value === false) {
      trace.reason = "applies_if";
      return done("not_applicable");
    }
  }

  // An applicable exception replaces the clause. Order between exceptions exists only through
  // exception_of itself (an exception of an exception), so two applicable ones are a conflict.
  const exceptions = set.clauses
    .filter((c) => c.exception_of === clause.lineage && inForce(c, on))
    .map((c) => ({ clause: c, applies: applicability(c, facts) }));
  if (exceptions.length > 0) {
    trace.exceptions = exceptions.map((e) => ({
      clause: e.clause.id,
      applies: e.applies.value === null ? "unknown" : e.applies.value ? "true" : "false",
    }));
    const firing = exceptions.filter((e) => e.applies.value === true);
    if (firing.length > 1) return done("conflict");
    const open = exceptions.filter((e) => e.applies.value === null);
    if (open.length > 0)
      return done("incomplete", { missing: union(open.map((e) => e.applies.missing)) });
    if (firing.length === 1) {
      const result = evaluateClause(set, firing[0]!.clause, facts, on, [...path, clause.lineage]);
      trace.replaced_by = result.trace;
      return { ...result, trace: { ...trace, state: result.state } };
    }
  }

  if (clause.kind === "parameter") {
    return done("resolved", {
      value: Object.fromEntries(Object.entries(clause.params).map(([n, p]) => [n, p.value])),
    });
  }
  if (clause.kind === "decision") return decide(clause, env, trace, done);

  trace.outputs = [];
  const value: Record<string, string> = {};
  const missing: string[][] = [];
  for (const [name, node] of Object.entries(clause.output)) {
    const out = evaluateNode(node, env);
    env.set(`output.${name}`, out.value);
    value[name] = out.trace.value;
    trace.outputs.push({ name, value: out.trace.value, expr: out.trace });
    if (out.value === null) missing.push(out.missing);
  }
  return missing.length > 0
    ? done("incomplete", { missing: union(missing) })
    : done("resolved", { value });
}

/** Whether a clause's own condition holds: true, false or unknown, with the facts it lacks. */
function applicability(clause: Clause, facts: Facts): { value: boolean | null; missing: string[] } {
  if (!clause.applies_if) return { value: true, missing: [] };
  const env: Env = new Map();
  for (const [name, p] of Object.entries(clause.params))
    env.set(`params.${name}`, parseLiteral(p.value)!.value);
  for (const [name, f] of Object.entries(clause.facts)) {
    env.set(`facts.${name}`, readValue(given(facts, name), f.type, `fact ${name}`));
  }
  const { value, missing } = evaluateNode(clause.applies_if, env);
  return { value: value as boolean | null, missing };
}

/** Hit policy unique: exactly one row matches. A row with an unknown input neither matches nor fails. */
function decide(
  clause: Clause,
  env: Env,
  trace: Trace,
  done: (s: State, r?: Omit<Result, "state" | "trace">) => Result,
): Result {
  const hits: NonNullable<Clause["rows"]> = [];
  const open: string[][] = [];
  for (const row of clause.rows ?? []) {
    const tests = Object.entries(row.when).map(([input, accepted]) => {
      const value = env.get(`facts.${input}`) ?? null;
      return { input, holds: value === null ? null : accepted.includes(String(value)) };
    });
    if (tests.some((t) => t.holds === false)) continue;
    const unknown = tests.filter((t) => t.holds === null).map((t) => t.input);
    if (unknown.length > 0) open.push(unknown);
    else hits.push(row);
  }
  if (hits.length > 1) return done("conflict");
  if (open.length > 0) return done("incomplete", { missing: union(open) });
  const row = hits[0];
  if (!row) return done("unsupported");
  const source = clause.sources.find((s) => s.ref === row.source)!;
  trace.row = {
    id: row.id,
    source: { ref: source.ref, quote: source.quote },
    when: row.when,
    then: row.then,
  };
  return done("resolved", { value: row.then });
}

function evaluateNode(node: Node, env: Env): Evaluated {
  const type = typeName(node.type);
  const leaf = (value: Runtime, missing: string[], extra: Partial<TraceNode>): Evaluated => ({
    value,
    missing,
    trace: { op: node.op, type, value: formatValue(value, node.type), ...extra },
  });
  if (node.op === "lit") {
    // An enum member stands for itself.
    return leaf(node.type.kind === "Enum" ? node.value : parseLiteral(node.value)!.value, [], {});
  }
  if (node.op === "ref") {
    const value = env.get(node.ref) ?? null;
    const missing =
      value === null && node.ref.startsWith("facts.") ? [node.ref.slice("facts.".length)] : [];
    return leaf(value, missing, { ref: node.ref });
  }
  if (node.op === "round") {
    const step = parseLiteral(node.step)!.value as Dec;
    const inner = node.args[0];
    // A rounded division is rounded from the exact quotient, never from a truncated one.
    const operands =
      inner.op === "div" ? inner.args.map((a) => evaluateNode(a, env)) : [evaluateNode(inner, env)];
    const [a, b] = [
      operands[0]!.value as Dec | null,
      operands.length > 1 ? (operands[1]!.value as Dec | null) : ONE,
    ];
    const value =
      a === null || b === null ? null : (divRound(a, b, node.mode, step) ?? divisionByZero());
    const traces = operands.map((o) => o.trace);
    // The quotient itself may have no decimal writing: its node shows the division, not a value.
    const quotient = {
      op: "div",
      type: typeName(inner.type),
      value: traces.map((t) => t.value).join(" / "),
      args: traces,
    };
    const args = inner.op === "div" ? [quotient] : traces;
    return leaf(value, value === null ? union(operands.map((o) => o.missing)) : [], {
      mode: node.mode,
      step: node.step,
      args,
    });
  }
  // `and` / `or` read left to right and stop once the left operand decides: the right one is then
  // not evaluated, which is how a condition guards a division (`b != 0 and round(a / b, ...) > 2`).
  const operands: Evaluated[] = [];
  for (const arg of node.args) {
    const decided =
      (node.op === "and" && operands[0]?.value === false) ||
      (node.op === "or" && operands[0]?.value === true);
    operands.push(
      decided
        ? {
            value: null,
            missing: [],
            trace: { op: arg.op, type: typeName(arg.type), value: "not evaluated" },
          }
        : evaluateNode(arg, env),
    );
  }
  const values = operands.map((o) => o.value);
  const value = apply(node.op, values);
  // Only the operands that are unknown keep the result unknown: `false and unknown` lacks nothing.
  const missing =
    value === null ? union(operands.filter((o) => o.value === null).map((o) => o.missing)) : [];
  return leaf(value, missing, { args: operands.map((o) => o.trace) });
}

function divisionByZero(): never {
  throw new ClausalError("type", "division by zero");
}

function apply(op: Exclude<Node["op"], "lit" | "ref" | "round">, values: Runtime[]): Runtime {
  const [a, b] = values as [Runtime, Runtime];
  if (op === "and")
    return a === false || b === false ? false : a === null || b === null ? null : true;
  if (op === "or") return a === true || b === true ? true : a === null || b === null ? null : false;
  if (values.includes(null)) return null;
  if (op === "not") return !a;
  if (op === "eq" || op === "ne" || op === "lt" || op === "le" || op === "gt" || op === "ge") {
    const order =
      typeof a === "object"
        ? cmp(a as Dec, b as Dec)
        : a === b
          ? 0
          : (a as string | boolean) < (b as string | boolean)
            ? -1
            : 1;
    return {
      eq: order === 0,
      ne: order !== 0,
      lt: order < 0,
      le: order <= 0,
      gt: order > 0,
      ge: order >= 0,
    }[op];
  }
  const numbers = values as Dec[];
  const [x, y] = numbers as [Dec, Dec];
  switch (op) {
    case "neg":
      return neg(x);
    case "add":
      return add(x, y);
    case "sub":
      return sub(x, y);
    case "mul":
      return mul(x, y);
    case "div":
      return divExact(x, y) ?? divisionByZero();
    case "min":
      return numbers.reduce((m, v) => (cmp(v, m) < 0 ? v : m));
    case "max":
      return numbers.reduce((m, v) => (cmp(v, m) > 0 ? v : m));
  }
}
