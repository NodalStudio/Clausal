// Types and values of version 0.1. A value travels as the literal a clause would write
// (`1500.00 EUR`, `1 %`, `2015-01-01`, `true`, `unknown`); inside the engine it is a `Runtime`
// read with the type its expression was given when the clause was loaded.

import { type Dec, formatDec, parseDec, shift } from "./decimal.ts";

export type Type =
  | { kind: "Boolean" | "Integer" | "Decimal" | "Ratio" | "LocalDate" }
  | { kind: "Money"; currency: string }
  | { kind: "Enum"; values: string[] };

/** null is the unknown value. Dates and enum members are strings. */
export type Runtime = null | boolean | Dec | string;

export type IssueCode =
  | "schema"
  | "syntax"
  | "type"
  | "cycle"
  | "duplicate-id"
  | "source-without-quote"
  | "literal-not-in-quote"
  | "validity-gap"
  | "validity-overlap"
  | "unknown-parent"
  | "unordered-exceptions"
  | "decision-gap"
  | "decision-overlap"
  | "example-failed";

export class ClausalError extends Error {
  code: IssueCode;
  constructor(code: IssueCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const UNKNOWN = "unknown";
const ENUM_MEMBER = /^[a-z][a-z0-9_]*$/;
const SIMPLE = ["Boolean", "Integer", "Decimal", "Ratio", "LocalDate"] as const;

export function typeName(t: Type): string {
  if (t.kind === "Money") return `Money<${t.currency}>`;
  if (t.kind === "Enum") return `Enum<${t.values.join(" | ")}>`;
  return t.kind;
}

/** Reads `Money<EUR>`, `Enum<a | b>` or a simple type name. */
export function parseType(text: string): Type {
  const simple = SIMPLE.find((k) => k === text);
  if (simple) return { kind: simple };
  const money = /^Money<([A-Z]{3})>$/.exec(text);
  if (money) return { kind: "Money", currency: money[1]! };
  const members = /^Enum<(.+)>$/.exec(text);
  if (members) {
    const values = members[1]!.split("|").map((v) => v.trim());
    if (values.includes(UNKNOWN))
      throw new ClausalError(
        "type",
        `"${UNKNOWN}" cannot be a member of ${text}: it is the unknown value of every type`,
      );
    if (values.every((v) => ENUM_MEMBER.test(v)) && new Set(values).size === values.length) {
      return { kind: "Enum", values };
    }
  }
  throw new ClausalError(
    "type",
    `unknown type "${text}" (version 0.1 has ${SIMPLE.join(", ")}, Money<CUR>, Enum<a | b>)`,
  );
}

export function isLocalDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return days !== undefined && day >= 1 && day <= days;
}

/** Reads a literal that carries its own type; null for anything else (an enum member, a typo). */
export function parseLiteral(text: string): { type: Type; value: Runtime } | null {
  if (text === "true" || text === "false")
    return { type: { kind: "Boolean" }, value: text === "true" };
  if (isLocalDate(text)) return { type: { kind: "LocalDate" }, value: text };
  const m = /^(-?\d+(?:\.\d+)?)(?: ?(%)| ([A-Z]{3}))?$/.exec(text);
  const dec = m && parseDec(m[1]!);
  if (!m || !dec) return null;
  if (m[2]) return { type: { kind: "Ratio" }, value: shift(dec, -2) };
  if (m[3]) return { type: { kind: "Money", currency: m[3] }, value: dec };
  return { type: { kind: dec.s === 0 ? "Integer" : "Decimal" }, value: dec };
}

/**
 * Reads a literal as a value of the given type. An Integer may stand for a Decimal, and either
 * for a Ratio (`0.01` is `1 %`); nothing else converts.
 */
export function readValue(text: string, type: Type, what: string): Runtime {
  if (text === UNKNOWN) return null;
  if (type.kind === "Enum") {
    if (type.values.includes(text)) return text;
    throw new ClausalError("type", `${what}: "${text}" is not one of ${typeName(type)}`);
  }
  const lit = parseLiteral(text);
  const widens =
    lit !== null &&
    ((type.kind === "Decimal" && lit.type.kind === "Integer") ||
      (type.kind === "Ratio" && (lit.type.kind === "Integer" || lit.type.kind === "Decimal")));
  if (lit === null || !(widens || sameType(lit.type, type))) {
    throw new ClausalError("type", `${what}: "${text}" is not a ${typeName(type)}`);
  }
  return lit.value;
}

export function formatValue(value: Runtime, type: Type): string {
  if (value === null) return UNKNOWN;
  if (typeof value === "boolean") return String(value);
  if (typeof value === "string") return value;
  if (type.kind === "Ratio") return `${formatDec(shift(value, 2))} %`;
  if (type.kind === "Money") return `${formatDec(value)} ${type.currency}`;
  return formatDec(value);
}

export function sameType(a: Type, b: Type): boolean {
  return typeName(a) === typeName(b);
}

export const isEnumMember = (text: string): boolean => ENUM_MEMBER.test(text);
