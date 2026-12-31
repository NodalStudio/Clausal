// The checks behind `clausal check`: everything a set of clauses must satisfy before a person reviews it.
// Works on file contents, so it reads nothing itself.

import { type Clause, domain, parseClause } from "./clause.ts";
import { type ClauseSet, evaluate, type Facts } from "./evaluate.ts";
import type { Node } from "./typing.ts";
import { ClausalError, type IssueCode, parseLiteral, type Type, typeName } from "./values.ts";
import { cmp, type Dec } from "./decimal.ts";

export type Issue = { code: IssueCode; file: string; clause?: string; message: string };
export type CheckReport = { issues: Issue[]; set: ClauseSet; examples: number };

/** Above this many combinations a table is refused rather than enumerated. */
const MAX_COMBINATIONS = 10_000;

export function check(files: { file: string; text: string }[]): CheckReport {
  const issues: Issue[] = [];
  const loaded: { file: string; clause: Clause }[] = [];
  for (const { file, text } of files) {
    try {
      loaded.push({ file, clause: parseClause(text) });
    } catch (e) {
      if (!(e instanceof ClausalError)) throw e;
      issues.push({ code: e.code, file, message: e.message });
    }
  }
  const report = (code: IssueCode, at: { file: string; clause: Clause }, message: string): void => {
    issues.push({ code, file: at.file, clause: at.clause.id, message });
  };

  const byId = new Map<string, string>();
  for (const l of loaded) {
    const first = byId.get(l.clause.id);
    if (first) report("duplicate-id", l, `id ${l.clause.id} is already used by ${first}`);
    else byId.set(l.clause.id, l.file);
  }

  // Revisions of one lineage follow each other without a gap and without an overlap.
  const lineages = Map.groupBy(loaded, (l) => l.clause.lineage);
  for (const revisions of lineages.values()) {
    const ordered = revisions.toSorted((a, b) =>
      a.clause.valid.from < b.clause.valid.from ? -1 : 1,
    );
    ordered.slice(1).forEach((next, i) => {
      const [end, start] = [ordered[i]!.clause.valid.to, next.clause.valid.from];
      if (ordered[i]!.clause.id === next.clause.id) return;
      if (end === undefined || end > start)
        report(
          "validity-overlap",
          next,
          `starts on ${start}, while ${ordered[i]!.clause.id} is valid until ${end ?? "further notice"}`,
        );
      else if (end < start)
        report(
          "validity-gap",
          next,
          `starts on ${start}, but ${ordered[i]!.clause.id} ends on ${end}: nothing is in force in between`,
        );
    });
  }

  const cyclic = new Set<Clause>();
  for (const l of loaded) {
    const parent = l.clause.exception_of;
    if (parent === undefined) continue;
    if (!lineages.has(parent))
      report("unknown-parent", l, `exception_of names ${parent}, which is not in the set`);
    const chain = [l.clause.lineage];
    for (
      let up: string | undefined = parent;
      up !== undefined;
      up = lineages.get(up)?.[0]?.clause.exception_of
    ) {
      if (chain.includes(up)) {
        report("cycle", l, `exceptions depend on each other: ${[...chain, up].join(" -> ")}`);
        cyclic.add(l.clause);
        break;
      }
      chain.push(up);
    }
  }

  // One set of facts is read by a clause and by every exception below it, so a name they share
  // has one type in all of them that can be in force together.
  const root = (lineage: string): string => {
    const seen = [lineage];
    for (;;) {
      const up = lineages.get(seen.at(-1)!)?.[0]?.clause.exception_of;
      if (up === undefined) return seen.at(-1)!;
      // A cycle has no top; it is reported above, any member of it names the family.
      if (seen.includes(up)) return up;
      seen.push(up);
    }
  };
  const families = Map.groupBy(loaded, (l) => root(l.clause.lineage));
  for (const family of families.values()) {
    family.forEach((l, i) => {
      for (const other of family.slice(0, i)) {
        if (other.clause.lineage === l.clause.lineage || !overlap(l.clause, other.clause)) continue;
        for (const [name, fact] of Object.entries(l.clause.facts)) {
          if (!Object.hasOwn(other.clause.facts, name)) continue;
          const theirs = other.clause.facts[name]!.type;
          if (typeName(theirs) !== typeName(fact.type))
            report(
              "type",
              l,
              `fact ${name} is a ${typeName(fact.type)} here and a ${typeName(theirs)} in ${other.clause.id}: a clause and its exceptions read the same facts`,
            );
        }
      }
    });
  }

  const siblings = Map.groupBy(
    loaded.filter((l) => l.clause.exception_of),
    (l) => l.clause.exception_of!,
  );
  for (const group of siblings.values()) {
    group.forEach((a, i) => {
      for (const b of group.slice(i + 1)) {
        if (a.clause.lineage === b.clause.lineage || !overlap(a.clause, b.clause)) continue;
        const both = bothApply(a.clause, b.clause);
        if (both)
          report(
            "unordered-exceptions",
            b,
            `${a.clause.id} and ${b.clause.id} both depart from ${a.clause.exception_of} ${both}: make one the exception of the other, or their conditions exclusive`,
          );
      }
    });
  }

  const set: ClauseSet = { clauses: loaded.map((l) => l.clause) };
  let examples = 0;
  for (const l of loaded) {
    if (l.clause.kind === "decision")
      checkTable(l.clause, (code, message) => report(code, l, message));
    // A clause in a cycle of exceptions cannot be evaluated: the cycle is the issue to fix first.
    if (cyclic.has(l.clause)) continue;
    l.clause.examples.forEach((example, i) => {
      examples += 1;
      const failure = runExample(set, l.clause, example);
      if (failure) report("example-failed", l, `example ${i + 1}: ${failure}`);
    });
  }
  return { issues, set, examples };
}

const overlap = (a: Clause, b: Clause): boolean =>
  (b.valid.to === undefined || a.valid.from < b.valid.to) &&
  (a.valid.to === undefined || b.valid.from < a.valid.to);

/** Every assignment of the given enumerable facts, or null when there are too many. */
function combinations(facts: [string, string[]][]): Facts[] | null {
  let all: Facts[] = [{}];
  for (const [name, values] of facts) {
    all = all.flatMap((partial) => values.map((v) => ({ ...partial, [name]: v })));
    if (all.length > MAX_COMBINATIONS) return null;
  }
  return all;
}

const show = (facts: Facts): string =>
  Object.entries(facts)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ") || "(no input)";

/**
 * Says how two exceptions of one clause can apply together, or null when they provably cannot.
 * Proven only by enumeration, so only when every fact their conditions read is Boolean or Enum;
 * conditions on other types are left to evaluation, which reports the conflict when it happens.
 * A fact the two declare with different types is its own issue, and nothing is said here.
 */
function bothApply(a: Clause, b: Clause): string | null {
  if (!a.applies_if || !b.applies_if) return "and one of them has no applies_if";
  const facts = new Map<string, string[]>();
  for (const c of [a, b]) {
    for (const name of factsRead(c.applies_if!)) {
      const values = domain(c.facts[name]!.type);
      if (values === null || (facts.has(name) && facts.get(name)!.join() !== values.join()))
        return null;
      facts.set(name, values);
    }
  }
  const single = (c: Clause): ClauseSet => ({ clauses: [{ ...c, exception_of: undefined }] });
  const on = a.valid.from > b.valid.from ? a.valid.from : b.valid.from;
  const all = combinations([...facts]);
  if (all === null)
    return `and their conditions read more than ${MAX_COMBINATIONS} combinations of facts, which cannot be enumerated`;
  const hit = all.find((given) =>
    [a, b].every((c) => evaluate(single(c), c.lineage, given, { on }).state !== "not_applicable"),
  );
  return hit ? `and both apply when ${show(hit)}` : null;
}

function factsRead(node: Node): string[] {
  if (node.op === "ref")
    return node.ref.startsWith("facts.") ? [node.ref.slice("facts.".length)] : [];
  return node.op === "lit" ? [] : node.args.flatMap(factsRead);
}

/** Hit policy unique, proven on the whole domain: every combination of inputs matches exactly one row. */
function checkTable(clause: Clause, report: (code: IssueCode, message: string) => void): void {
  const all = combinations(
    Object.entries(clause.facts).map(([name, f]) => [name, domain(f.type)!]),
  );
  if (all === null)
    return report(
      "decision-gap",
      `more than ${MAX_COMBINATIONS} combinations of inputs: the table cannot be enumerated`,
    );
  const alone: ClauseSet = { clauses: [{ ...clause, exception_of: undefined }] };
  const gaps: string[] = [];
  const overlaps: string[] = [];
  for (const given of all) {
    const state = evaluate(alone, clause.lineage, given, { on: clause.valid.from }).state;
    if (state === "unsupported") gaps.push(show(given));
    if (state === "conflict") overlaps.push(show(given));
  }
  const some = (list: string[]): string =>
    list.slice(0, 3).join("; ") + (list.length > 3 ? `; and ${list.length - 3} more` : "");
  if (gaps.length > 0) report("decision-gap", `no row matches ${some(gaps)}`);
  if (overlaps.length > 0)
    report("decision-overlap", `more than one row matches ${some(overlaps)}`);
}

/** Runs one example through evaluate(); returns what differs, or null when it holds. */
export function runExample(
  set: ClauseSet,
  clause: Clause,
  example: Clause["examples"][number],
): string | null {
  const facts = factsBelow(set, clause);
  const stranger = Object.keys(example.given).find((name) => !facts.has(name));
  if (stranger)
    return `given "${stranger}" is not a fact of ${clause.lineage} or of its exceptions`;
  let result;
  try {
    result = evaluate(set, clause.lineage, example.given, { on: example.on ?? clause.valid.from });
  } catch (e) {
    if (!(e instanceof ClausalError)) throw e;
    return e.message;
  }
  const missing = result.missing ? ` (missing: ${result.missing.join(", ")})` : "";
  if (typeof example.expect === "string") {
    return result.state === example.expect
      ? null
      : `expected ${example.expect}, got ${result.state}${missing}`;
  }
  if (result.state !== "resolved") return `expected a value, got ${result.state}${missing}`;
  for (const [name, expected] of Object.entries(example.expect)) {
    const actual =
      result.value && Object.hasOwn(result.value, name) ? result.value[name] : undefined;
    if (actual === undefined) return `the clause has no output "${name}"`;
    if (!sameValue(expected, actual)) return `${name}: expected ${expected}, got ${actual}`;
  }
  return null;
}

/** The names of the facts a clause reads, in any revision, with those of the exceptions below it. */
function factsBelow(set: ClauseSet, clause: Clause): Set<string> {
  const lineages = new Set([clause.lineage]);
  for (let size = 0; size !== lineages.size;) {
    size = lineages.size;
    for (const c of set.clauses)
      if (c.exception_of !== undefined && lineages.has(c.exception_of)) lineages.add(c.lineage);
  }
  return new Set(
    set.clauses.filter((c) => lineages.has(c.lineage)).flatMap((c) => Object.keys(c.facts)),
  );
}

/**
 * `1000.00 EUR` and `1000.0000 EUR` are the same amount, `5` and `5.0` the same number; `1000`
 * and `1000.00 EUR` are not the same thing.
 */
function sameValue(expected: string, actual: string): boolean {
  const [e, a] = [parseLiteral(expected), parseLiteral(actual)];
  if (!e || !a) return expected === actual;
  const quantity = (t: Type): string => (t.kind === "Integer" ? "Decimal" : typeName(t));
  if (quantity(e.type) !== quantity(a.type)) return false;
  return typeof e.value === "object"
    ? cmp(e.value as Dec, a.value as Dec) === 0
    : e.value === a.value;
}
