// Expression text -> syntax tree. A closed grammar: literals, names, + - * /, comparisons,
// and / or / not, min, max, round(x, mode, step). Nothing is evaluated here and nothing is
// executed anywhere: the tree is plain data.

import { ROUND_MODES, type RoundMode } from "./decimal.ts";
import { ClausalError } from "./values.ts";

export type BinaryOp =
  | "add"
  | "sub"
  | "mul"
  | "div"
  | "lt"
  | "le"
  | "gt"
  | "ge"
  | "eq"
  | "ne"
  | "and"
  | "or";

export type Ast =
  | { op: "lit"; text: string }
  | { op: "enum"; text: string }
  | { op: "name"; name: string }
  | { op: BinaryOp | "neg" | "not" | "min" | "max"; args: Ast[] }
  | { op: "round"; mode: RoundMode; step: string; args: [Ast] };

type Token = { kind: "lit" | "enum" | "name" | "sym"; text: string; at: number };

// A date is matched before a number, so `2015-01-01` is a date and never two subtractions. A
// number has no leading zero.
const DATE = /^\d{4}-\d{2}-\d{2}(?![\w.-])/;
const DATE_SHAPED = /^\d{4}-\d{2}-\d{2}/;
const TOKENS: [Token["kind"], RegExp][] = [
  ["lit", DATE],
  ["lit", /^(?:0|[1-9]\d*)(?:\.\d+)?(?: ?%| [A-Z]{3}(?![\w.]))?(?![\w.])/],
  ["enum", /^'[a-z][a-z0-9_]*'/],
  ["name", /^[a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)*/],
  ["sym", /^(?:<=|>=|==|!=|[-+*/<>(),])/],
];

/** Bounds the depth of the tree, so that parsing, typing and evaluating it never exhaust the stack. */
const MAX_TOKENS = 1000;

function tokenise(text: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const rest = text.slice(at);
    const space = /^\s+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    // What starts like a date is a date or an error, never the subtractions it could be read as.
    if (DATE_SHAPED.test(rest) && !DATE.test(rest))
      throw new ClausalError(
        "syntax",
        `"${rest.slice(0, 12)}" at ${at} is not a date in "${text}"`,
      );
    const found = TOKENS.map(([kind, re]) => [kind, re.exec(rest)] as const).find(([, m]) => m);
    if (!found)
      throw new ClausalError("syntax", `unexpected "${rest.slice(0, 12)}" at ${at} in "${text}"`);
    const [kind, m] = found;
    tokens.push({ kind, text: kind === "enum" ? m![0].slice(1, -1) : m![0], at });
    at += m![0].length;
    if (tokens.length > MAX_TOKENS)
      throw new ClausalError("syntax", `an expression has at most ${MAX_TOKENS} tokens`);
  }
  return tokens;
}

// Binding powers, loosest first. Comparisons do not chain: `a < b < c` is refused.
const BINARY = new Map<string, [BinaryOp, number]>([
  ["or", ["or", 1]],
  ["and", ["and", 2]],
  ["==", ["eq", 4]],
  ["!=", ["ne", 4]],
  ["<", ["lt", 4]],
  ["<=", ["le", 4]],
  [">", ["gt", 4]],
  [">=", ["ge", 4]],
  ["+", ["add", 5]],
  ["-", ["sub", 5]],
  ["*", ["mul", 6]],
  ["/", ["div", 6]],
]);
const NOT_POWER = 3;
const COMPARISON = 4;
const UNARY_MINUS = 7;
/** Words of the language: never the name of a param, a fact or an output. */
export const RESERVED = new Set([
  "and",
  "or",
  "not",
  "min",
  "max",
  "round",
  "true",
  "false",
  "unknown",
]);

export function parseExpression(text: string): Ast {
  const tokens = tokenise(text);
  let pos = 0;

  const fail = (expected: string): never => {
    const t = tokens[pos];
    throw new ClausalError(
      "syntax",
      `expected ${expected} ${t ? `at ${t.at}, found "${t.text}"` : "at the end"} in "${text}"`,
    );
  };
  const peek = (symbol: string): boolean =>
    tokens[pos]?.kind !== "enum" && tokens[pos]?.text === symbol;
  const eat = (symbol: string): void => {
    if (!peek(symbol)) fail(`"${symbol}"`);
    pos += 1;
  };
  const args = (): Ast[] => {
    eat("(");
    const list = [expression(0)];
    while (peek(",")) {
      pos += 1;
      list.push(expression(0));
    }
    eat(")");
    return list;
  };

  function primary(): Ast {
    const t = tokens[pos] ?? fail("a value");
    pos += 1;
    if (t.kind === "lit" || t.kind === "enum") return { op: t.kind, text: t.text };
    if (t.text === "true" || t.text === "false") return { op: "lit", text: t.text };
    if (t.text === "(") {
      const inner = expression(0);
      eat(")");
      return inner;
    }
    if (t.text === "-") return { op: "neg", args: [expression(UNARY_MINUS)] };
    if (t.text === "not") return { op: "not", args: [expression(NOT_POWER)] };
    if (t.text === "min" || t.text === "max") {
      const list = args();
      if (list.length < 2) fail(`at least two arguments to ${t.text}`);
      return { op: t.text, args: list };
    }
    if (t.text === "round") return round();
    if (t.kind === "name" && !RESERVED.has(t.text)) return { op: "name", name: t.text };
    pos -= 1;
    return fail("a value");
  }

  // round(x, mode, step): the mode is a keyword and the step a literal, never expressions.
  function round(): Ast {
    eat("(");
    const x = expression(0);
    eat(",");
    const mode =
      ROUND_MODES.find((m) => m === tokens[pos]?.text) ??
      fail(`a rounding mode (${ROUND_MODES.join(", ")})`);
    pos += 1;
    eat(",");
    const step = tokens[pos]?.kind === "lit" ? tokens[pos]! : fail("a literal step");
    pos += 1;
    eat(")");
    return { op: "round", mode, step: step.text, args: [x] };
  }

  function expression(min: number): Ast {
    let left = primary();
    for (;;) {
      const t = tokens[pos];
      const binary = t && t.kind !== "enum" && t.kind !== "lit" ? BINARY.get(t.text) : undefined;
      if (!binary || binary[1] < min) return left;
      const [op, power] = binary;
      pos += 1;
      const right = expression(power + 1);
      left = { op, args: [left, right] };
      if (power === COMPARISON && BINARY.get(tokens[pos]?.text ?? "")?.[1] === COMPARISON)
        fail("no second comparison");
    }
  }

  const tree = expression(0);
  if (pos < tokens.length) fail("an operator");
  return tree;
}

/** The names an expression refers to, in order of appearance. */
export function namesIn(ast: Ast): string[] {
  if (ast.op === "name") return [ast.name];
  if (ast.op === "lit" || ast.op === "enum") return [];
  return ast.args.flatMap(namesIn);
}
