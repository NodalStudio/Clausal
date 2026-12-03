// The authoring format, as strict schemas: an unknown key is refused, never ignored. Files are
// read with YAML's failsafe schema, so every scalar arrives as the text the author wrote and no
// amount ever passes through a JS number.

import { z } from "zod";
import { RESERVED } from "./expr.ts";
import { isLocalDate } from "./values.ts";

export const KINDS = ["parameter", "calculation", "decision"] as const;
export const ANCHORS = ["event.date", "payment.date", "period.start", "period.end"] as const;
export const UNRESOLVED_STATES = [
  "not_applicable",
  "incomplete",
  "conflict",
  "unsupported",
] as const;

const NAME = /^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*$/;
/** A clause id, optionally a revision of its lineage: `es.vat.rate` or `es.vat.rate@2012-09-01`. */
export const CLAUSE_ID = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*(@\d{4}-\d{2}-\d{2})?$/;

const date = z.string().refine(isLocalDate, "not a date (YYYY-MM-DD)");
const name = z
  .string()
  .regex(NAME, "not a name (lower case, digits, _ and dots)")
  .refine((n) => !RESERVED.has(n), "a word of the expression language cannot be a name");
const text = z.string().min(1);

const source = z.strictObject({
  ref: text,
  // Optional here so that its absence is reported as its own check, not as a schema error.
  quote: z.string().optional(),
  supports: z.array(text).optional(),
});

const param = z.strictObject({
  value: text,
  origin: z.enum(["literal", "derived"]),
  text: text.optional(),
});

const fact = z.strictObject({
  type: text,
  from: z.enum(["recorded", "derived", "qualified"]),
});

const example = z.strictObject({
  on: date.optional(),
  given: z.record(name, text).default({}),
  expect: z.union([
    z.enum(UNRESOLVED_STATES),
    z.record(name, text).refine((o) => Object.keys(o).length > 0, "compares no output"),
  ]),
});

const row = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, "not a row id"),
  source: text,
  when: z.record(name, z.union([text, z.array(text).min(1)])).default({}),
  then: z.record(name, text),
});

export const clauseSchema = z.strictObject({
  id: z.string().regex(CLAUSE_ID, "not a clause id"),
  kind: z.enum(KINDS),
  title: text,
  valid: z.strictObject({ from: date, to: date.optional() }),
  sources: z.array(source).min(1),
  params: z.record(name, param).default({}),
  facts: z.record(name, fact).default({}),
  anchor: z.enum(ANCHORS).optional(),
  applies_if: text.optional(),
  output: z.record(name, text).default({}),
  rounding: z.record(name, text).default({}),
  plain: z.record(z.string().regex(/^[a-z]{2}$/), text).optional(),
  examples: z.array(example).default([]),
  exception_of: z.string().regex(CLAUSE_ID).optional(),
  hit_policy: z.literal("unique").optional(),
  rows: z.array(row).optional(),
});

export type RawClause = z.infer<typeof clauseSchema>;
