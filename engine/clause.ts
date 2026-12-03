// One authored document -> one loaded clause: names resolved, expressions typed, every
// per-clause rule of the format enforced. Throws the first problem it finds, with its code.

import { createHash } from "node:crypto";
import { parse as parseYaml } from "yaml";
import { ROUND_MODES, type Dec } from "./decimal.ts";
import { type Ast, namesIn, parseExpression } from "./expr.ts";
import { clauseSchema, type RawClause } from "./schema.ts";
import { type Node, type Scope, typeExpression } from "./typing.ts";
import {
  ClausalError,
  formatValue,
  isEnumMember,
  parseLiteral,
  parseType,
  readValue,
  sameType,
  type Type,
  typeName,
} from "./values.ts";

export type Source = { ref: string; quote: string; supports?: string[] };
export type Param = { type: Type; value: string; origin: "literal" | "derived"; text?: string };
export type Fact = { type: Type; from: "recorded" | "derived" | "qualified" };
export type Row = {
  id: string;
  source: string;
  when: Record<string, string[]>;
  then: Record<string, string>;
};

export type Clause = {
  id: string;
  /** The id without its `@date` revision suffix: what callers and `exception_of` name. */
  lineage: string;
  kind: RawClause["kind"];
  title: string;
  valid: { from: string; to?: string };
  sources: Source[];
  params: Record<string, Param>;
  facts: Record<string, Fact>;
  anchor?: RawClause["anchor"];
  applies_if?: Node;
  /** Typed trees in declared order (calculation), clause-level rounding already applied. */
  output: Record<string, Node>;
  /** Decision only. */
  rows?: Row[];
  plain?: Record<string, string>;
  examples: RawClause["examples"];
  exception_of?: string;
  /** sha256 of the loaded clause, written as JSON in this field order. */
  hash: string;
};

const squash = (s: string): string => s.replace(/\s+/g, " ").trim();

/** Whether a parsed document holds the key `__proto__` anywhere: no plain object can carry it. */
function holdsProtoKey(doc: unknown): boolean {
  if (typeof doc !== "object" || doc === null) return false;
  return Object.hasOwn(doc, "__proto__") || Object.values(doc).some(holdsProtoKey);
}

export function parseClause(yamlText: string): Clause {
  let doc: unknown;
  try {
    doc = parseYaml(yamlText, { schema: "failsafe" });
  } catch (e) {
    throw new ClausalError("schema", `not valid YAML: ${(e as Error).message}`);
  }
  if (holdsProtoKey(doc)) throw new ClausalError("schema", '"__proto__" cannot be a key');
  const parsed = clauseSchema.safeParse(doc);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (i) => `${i.path.join(".") || "(document)"}: ${i.message}`,
    );
    throw new ClausalError("schema", problems.join("; "));
  }
  return loadClause(parsed.data);
}

function loadClause(raw: RawClause): Clause {
  const fail = (message: string, code: ClausalError["code"] = "schema"): never => {
    throw new ClausalError(code, message);
  };
  const [lineage, revision] = raw.id.split("@") as [string, string | undefined];
  if (revision && revision !== raw.valid.from)
    fail(`the revision suffix @${revision} must be valid.from (${raw.valid.from})`);
  if (raw.valid.to && raw.valid.to <= raw.valid.from) fail("valid.to must be after valid.from");

  const sources = raw.sources.map((s): Source => {
    const quote = squash(s.quote ?? "");
    if (!quote) fail(`source ${s.ref} has no quote`, "source-without-quote");
    return { ref: s.ref, quote, ...(s.supports && { supports: s.supports }) };
  });

  const names = [...Object.keys(raw.params), ...Object.keys(raw.facts), ...Object.keys(raw.output)];
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice) fail(`"${twice}" names more than one of the clause's params, facts and outputs`);

  const scope: Scope = new Map();
  const params: Record<string, Param> = {};
  for (const [name, p] of Object.entries(raw.params)) {
    const lit =
      parseLiteral(p.value) ?? fail(`param ${name}: "${p.value}" is not a typed literal`, "type");
    params[name] = {
      type: lit.type,
      value: formatValue(lit.value, lit.type),
      origin: p.origin,
      // White space is collapsed as in the quotes, so that the text is found in them as written here.
      ...(p.text && { text: squash(p.text) }),
    };
    const constant = typeof lit.value === "object" ? (lit.value as Dec) : undefined;
    scope.set(name, { ref: `params.${name}`, type: lit.type, ...(constant && { constant }) });
  }
  const facts: Record<string, Fact> = {};
  for (const [name, f] of Object.entries(raw.facts)) {
    facts[name] = { type: parseType(f.type), from: f.from };
    scope.set(name, { ref: `facts.${name}`, type: facts[name].type });
  }

  const clause: Clause = {
    id: raw.id,
    lineage,
    kind: raw.kind,
    title: raw.title,
    valid: raw.valid,
    sources,
    params,
    facts,
    ...(raw.anchor && { anchor: raw.anchor }),
    ...(raw.applies_if && { applies_if: booleanExpression(raw.applies_if, scope) }),
    output: {},
    ...(raw.plain && { plain: raw.plain }),
    examples: raw.examples,
    ...(raw.exception_of && { exception_of: raw.exception_of }),
    hash: "",
  };

  const has = { output: Object.keys(raw.output).length > 0, rows: raw.rows !== undefined };
  if (raw.kind === "calculation") {
    if (!has.output || has.rows || raw.hit_policy) fail("a calculation has an output and no rows");
    clause.output = typeOutputs(raw, scope);
  } else {
    if (has.output || Object.keys(raw.rounding).length > 0)
      fail(`a ${raw.kind} has no output and no rounding`);
    if (raw.kind === "parameter") {
      const extra = has.rows || raw.hit_policy || raw.applies_if || Object.keys(facts).length > 0;
      if (extra || Object.keys(params).length === 0)
        fail("a parameter has params, and no facts, applies_if or rows");
    } else {
      if (Object.keys(params).length > 0)
        fail("a decision has no params: its values are in its rows");
      clause.rows = loadRows(raw, clause);
    }
  }

  for (const s of sources) {
    for (const target of s.supports ?? []) {
      // `params.allowance.rate` is the param `allowance.rate`: only the first dot separates.
      const dot = target.indexOf(".");
      const [where, name] =
        dot < 0 ? [target, undefined] : [target.slice(0, dot), target.slice(dot + 1)];
      const known =
        (where === "params" && name !== undefined && Object.hasOwn(params, name)) ||
        (where === "output" &&
          (name === undefined ? raw.kind !== "parameter" : Object.hasOwn(clause.output, name))) ||
        (target === "applies_if" && clause.applies_if !== undefined) ||
        target === "valid" ||
        (target === "anchor" && clause.anchor !== undefined) ||
        (where === "rows" && clause.rows?.some((r) => r.id === name));
      if (!known) fail(`source ${s.ref} supports "${target}", which this clause does not have`);
    }
  }
  for (const [name, p] of Object.entries(params)) {
    if (p.origin !== "literal") continue;
    const text =
      p.text ??
      fail(`param ${name} is literal and needs the text it was read from`, "literal-not-in-quote");
    if (!sourcesOf(clause, `params.${name}`).some((s) => s.quote.includes(text))) {
      fail(
        `param ${name}: "${text}" does not appear verbatim in a quote of its sources`,
        "literal-not-in-quote",
      );
    }
  }

  clause.hash = createHash("sha256").update(JSON.stringify(clause)).digest("hex");
  return clause;
}

/** The sources that declare they support `target`; every source of the clause when none does. */
export function sourcesOf(clause: Clause, target: string): Source[] {
  const declared = clause.sources.filter((s) => s.supports?.includes(target));
  return declared.length > 0 ? declared : clause.sources;
}

function booleanExpression(text: string, scope: Scope): Node {
  const node = typeExpression(parseExpression(text), scope);
  if (node.type.kind !== "Boolean")
    throw new ClausalError("type", `applies_if is a ${typeName(node.type)}, not a Boolean`);
  return node;
}

function typeOutputs(raw: RawClause, scope: Scope): Record<string, Node> {
  const asts = new Map(
    Object.entries(raw.output).map(([name, text]) => [name, parseExpression(text)]),
  );
  const visiting = new Set<string>();
  const visit = (name: string, path: string[]): void => {
    if (visiting.has(name))
      throw new ClausalError(
        "cycle",
        `outputs depend on each other: ${[...path, name].join(" -> ")}`,
      );
    visiting.add(name);
    for (const used of namesIn(asts.get(name)!)) if (asts.has(used)) visit(used, [...path, name]);
    visiting.delete(name);
  };
  for (const name of asts.keys()) visit(name, []);

  const output: Record<string, Node> = {};
  const local: Scope = new Map(scope);
  for (const [name, ast] of asts) {
    const later = namesIn(ast).find((n) => asts.has(n) && !local.has(n));
    if (later)
      throw new ClausalError("type", `output ${name} uses ${later}, which is declared after it`);
    const rule = Object.hasOwn(raw.rounding, name) ? raw.rounding[name] : undefined;
    output[name] = typeExpression(withRounding(ast, rule), local);
    local.set(name, { ref: `output.${name}`, type: output[name].type });
  }
  const stray = Object.keys(raw.rounding).find((n) => !asts.has(n));
  if (stray) throw new ClausalError("schema", `rounding names "${stray}", which is not an output`);
  return output;
}

/** `rounding: { cap: half_up to 0.01 EUR }` is round(<cap's expression>, half_up, 0.01 EUR). */
function withRounding(ast: Ast, rule: string | undefined): Ast {
  if (rule === undefined) return ast;
  const m = /^([a-z_]+) to (.+)$/.exec(rule);
  const mode = ROUND_MODES.find((r) => r === m?.[1]);
  if (!m || !mode)
    throw new ClausalError(
      "syntax",
      `rounding "${rule}" is not "<${ROUND_MODES.join(" | ")}> to <step>"`,
    );
  return { op: "round", mode, step: m[2]!, args: [ast] };
}

/** The values a type can take when they can be listed; null otherwise. */
export function domain(type: Type): string[] | null {
  return type.kind === "Boolean" ? ["true", "false"] : type.kind === "Enum" ? type.values : null;
}

function loadRows(raw: RawClause, clause: Clause): Row[] {
  const fail = (message: string, code: ClausalError["code"] = "type"): never => {
    throw new ClausalError(code, message);
  };
  const rows = raw.rows ?? fail("a decision has rows", "schema");
  if (rows.length === 0) fail("a decision has at least one row", "schema");
  const open = Object.entries(clause.facts).find(([, f]) => domain(f.type) === null);
  if (open)
    fail(
      `decision input ${open[0]} is a ${typeName(open[1].type)}: inputs are Boolean or Enum, so that the table can be enumerated`,
    );

  const columns = Object.keys(rows[0]!.then);
  if (columns.length === 0) fail("a decision row gives at least one output", "schema");
  const kinds = new Map<string, Type | "enum">();
  return rows.map((r, i): Row => {
    if (rows.findIndex((o) => o.id === r.id) !== i)
      fail(`row id "${r.id}" is used twice`, "schema");
    if (!clause.sources.some((s) => s.ref === r.source))
      fail(`row ${r.id} cites ${r.source}, which is not a source of the clause`, "schema");
    const when: Record<string, string[]> = {};
    for (const [input, accepted] of Object.entries(r.when)) {
      const fact = Object.hasOwn(clause.facts, input)
        ? clause.facts[input]!
        : fail(`row ${r.id} tests "${input}", which is not a declared fact`);
      when[input] = [accepted].flat().map((v) => {
        const value = readValue(v, fact.type, `row ${r.id}, ${input}`);
        return value === null
          ? fail(`row ${r.id} tests ${input} against unknown`)
          : formatValue(value, fact.type);
      });
    }
    if (Object.keys(r.then).join() !== columns.join())
      fail(`row ${r.id} does not give the same outputs as the first row (${columns.join(", ")})`);
    const then: Record<string, string> = {};
    for (const [name, text] of Object.entries(r.then)) {
      const lit = parseLiteral(text);
      if (!lit && !isEnumMember(text))
        fail(`row ${r.id}: "${text}" is neither a typed literal nor an enum member`);
      const kind = lit ? lit.type : "enum";
      const first = kinds.get(name) ?? kind;
      kinds.set(name, first);
      if (first === "enum" ? kind !== "enum" : kind === "enum" || !sameType(first, kind)) {
        fail(`row ${r.id}: output ${name} does not have the type it has in the rows above`);
      }
      then[name] = lit ? formatValue(lit.value, lit.type) : text;
    }
    return { id: r.id, source: r.source, when, then };
  });
}
