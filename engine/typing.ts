// Syntax tree -> typed tree, the canonical form of an expression: plain JSON data in which
// every node carries its type. Every unit or type error is found here, when a clause is loaded.

import { dividesExactly, parseDec, type Dec, type RoundMode } from "./decimal.ts";
import type { Ast, BinaryOp } from "./expr.ts";
import { ClausalError, parseLiteral, sameType, type Type, typeName } from "./values.ts";

export type Node =
  | { op: "lit"; type: Type; value: string }
  | { op: "ref"; type: Type; ref: string }
  | { op: BinaryOp | "neg" | "not" | "min" | "max"; type: Type; args: Node[] }
  | { op: "round"; type: Type; mode: RoundMode; step: string; args: [Node] };

/** What a name stands for: `ref` is `params.rate`, `facts.x` or `output.cap`. */
export type Scope = Map<string, { ref: string; type: Type; constant?: Dec }>;

const BOOLEAN: Type = { kind: "Boolean" };
const SYMBOL: Record<string, string> = {
  add: "+",
  sub: "-",
  mul: "*",
  div: "/",
  lt: "<",
  le: "<=",
  gt: ">",
  ge: ">=",
  eq: "==",
  ne: "!=",
};

const isScalar = (t: Type): boolean =>
  t.kind === "Integer" || t.kind === "Decimal" || t.kind === "Ratio";
const isNumeric = (t: Type): boolean => isScalar(t) || t.kind === "Money";

/** The type of a + b, a - b, min(a, b): the same quantity on both sides, or Integer with Decimal. */
function sum(a: Type, b: Type): Type | null {
  if (!isNumeric(a) || !isNumeric(b)) return null;
  if (sameType(a, b)) return a;
  const kinds = [a.kind, b.kind].sort().join("+");
  return kinds === "Decimal+Integer" ? { kind: "Decimal" } : null;
}

function product(a: Type, b: Type): Type | null {
  if (a.kind === "Money") return isScalar(b) ? a : null;
  if (b.kind === "Money") return isScalar(a) ? b : null;
  if (!isScalar(a) || !isScalar(b)) return null;
  if (sameType(a, b)) return a;
  return { kind: "Decimal" };
}

function quotient(a: Type, b: Type): Type | null {
  if (a.kind === "Money") return sameType(a, b) ? { kind: "Ratio" } : isScalar(b) ? a : null;
  if (!isScalar(a) || !isScalar(b)) return null;
  return a.kind === "Ratio" && b.kind !== "Ratio" ? a : { kind: "Decimal" };
}

function comparable(a: Type, b: Type, ordered: boolean): boolean {
  if (sum(a, b)) return true;
  if (a.kind === "LocalDate" && b.kind === "LocalDate") return true;
  if (ordered) return false;
  if (a.kind === "Boolean" && b.kind === "Boolean") return true;
  if (a.kind !== "Enum" || b.kind !== "Enum") return false;
  return a.values.every((v) => b.values.includes(v)) || b.values.every((v) => a.values.includes(v));
}

export function typeExpression(ast: Ast, scope: Scope): Node {
  return typed(ast, scope, false);
}

function typed(ast: Ast, scope: Scope, rounded: boolean): Node {
  const fail = (message: string): never => {
    throw new ClausalError("type", message);
  };
  switch (ast.op) {
    case "lit": {
      const lit = parseLiteral(ast.text) ?? fail(`"${ast.text}" is not a literal`);
      return { op: "lit", type: lit.type, value: ast.text };
    }
    case "enum":
      return { op: "lit", type: { kind: "Enum", values: [ast.text] }, value: ast.text };
    case "name": {
      const found = scope.get(ast.name) ?? fail(`unknown name "${ast.name}"`);
      return { op: "ref", type: found.type, ref: found.ref };
    }
    case "round": {
      const x = typed(ast.args[0], scope, true);
      const step = parseLiteral(ast.step);
      const type = step && sum(x.type, step.type);
      if (!step || !type) return fail(`cannot round ${typeName(x.type)} to "${ast.step}"`);
      if ((step.value as Dec).n <= 0n) fail(`the rounding step "${ast.step}" must be positive`);
      return { op: "round", type, mode: ast.mode, step: ast.step, args: [x] };
    }
  }
  const args = ast.args.map((a) => typed(a, scope, false));
  const [a, b] = [args[0]!.type, args[1]?.type ?? args[0]!.type];
  const refuse = (): never =>
    fail(
      `cannot apply ${SYMBOL[ast.op] ?? ast.op} to ${args.map((n) => typeName(n.type)).join(" and ")}`,
    );
  let type: Type | null;
  switch (ast.op) {
    case "add":
    case "sub":
      type = sum(a, b);
      break;
    case "mul":
      type = product(a, b);
      break;
    case "div":
      type = quotient(a, b);
      if (type && !rounded) requireExactDivisor(ast.args[1]!, scope);
      break;
    case "min":
    case "max":
      type = args.reduce<Type | null>((t, n) => t && sum(t, n.type), a);
      break;
    case "neg":
      type = isNumeric(a) ? a : null;
      break;
    case "not":
    case "and":
    case "or":
      type = args.every((n) => n.type.kind === "Boolean") ? BOOLEAN : null;
      break;
    default:
      type = comparable(a, b, ast.op !== "eq" && ast.op !== "ne") ? BOOLEAN : null;
  }
  return { op: ast.op, type: type ?? refuse(), args };
}

/**
 * A division that is not the direct operand of round() must be exact whatever the facts are:
 * its divisor is a literal or a param whose digits hold no prime but 2 and 5.
 */
function requireExactDivisor(divisor: Ast, scope: Scope): void {
  const constant =
    divisor.op === "lit"
      ? parseDec(divisor.text)
      : divisor.op === "name"
        ? scope.get(divisor.name)?.constant
        : undefined;
  if (!constant || !dividesExactly(constant)) {
    throw new ClausalError(
      "type",
      "a division must be exact or explicitly rounded: wrap it in round(a / b, mode, step), or divide by a literal or param made of 2s and 5s",
    );
  }
}
