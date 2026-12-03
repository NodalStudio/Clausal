import { describe, expect, it } from "vitest";
import { evaluate } from "../evaluate.ts";
import { setOf, synthetic } from "./helpers.ts";

const allowance = synthetic(
  "synthetic.allowance",
  `sources:
  - ref: synthetic-text@1
    quote: the allowance is 10 percent of the base, at most 500 units
    supports: [params.rate, params.ceiling, output]
params:
  rate: { value: 10 %, origin: literal, text: "10 percent" }
  ceiling: { value: 500.00 EUR, origin: literal, text: "500 units" }
facts:
  base: { type: "Money<EUR>", from: recorded }
  resident: { type: Boolean, from: qualified }
anchor: period.end
applies_if: resident
output:
  raw: base * rate
  allowance: min(raw, ceiling)
rounding: { raw: half_up to 0.01 EUR }
`,
);

describe("evaluate", () => {
  const set = setOf(allowance);
  const on = "2024-06-30";

  it("resolves a calculation, earlier outputs feeding later ones", () => {
    const result = evaluate(
      set,
      "synthetic.allowance",
      { base: "1234.56 EUR", resident: "true" },
      { on },
    );
    expect(result.state).toBe("resolved");
    expect(result.value).toEqual({ raw: "123.46 EUR", allowance: "123.46 EUR" });
    expect(result.missing).toBeUndefined();
  });

  it("takes a clause-level rounding rule as the explicit rounding of a division", () => {
    const share = synthetic(
      "synthetic.share",
      `facts:
  total: { type: "Money<EUR>", from: recorded }
  heads: { type: Integer, from: recorded }
output:
  each: total / heads
rounding: { each: down to 0.01 EUR }
`,
    );
    const result = evaluate(
      setOf(share),
      "synthetic.share",
      { total: "100.00 EUR", heads: "3" },
      { on },
    );
    expect(result.value).toEqual({ each: "33.33 EUR" });
    expect(result.trace.outputs![0]!.expr.args![0]).toMatchObject({
      op: "div",
      value: "100.00 EUR / 3",
    });
  });

  it("is incomplete, with the missing facts, when a fact it needs is unknown", () => {
    expect(evaluate(set, "synthetic.allowance", { resident: "true" }, { on })).toMatchObject({
      state: "incomplete",
      missing: ["base"],
    });
    expect(evaluate(set, "synthetic.allowance", { base: "10.00 EUR" }, { on })).toMatchObject({
      state: "incomplete",
      missing: ["resident"],
    });
    expect(
      evaluate(set, "synthetic.allowance", { base: "unknown", resident: "true" }, { on }).value,
    ).toBeUndefined();
  });

  it("is not applicable when applies_if is false, whatever else is unknown", () => {
    const result = evaluate(set, "synthetic.allowance", { resident: "false" }, { on });
    expect(result).toMatchObject({ state: "not_applicable", trace: { reason: "applies_if" } });
  });

  it("is not applicable outside its validity, which is [from, to)", () => {
    const dated = setOf(
      synthetic("synthetic.dated", "valid: { from: 2020-01-01, to: 2021-01-01 }\n"),
    );
    const state = (day: string) =>
      evaluate(dated, "synthetic.dated", { base: "1" }, { on: day }).state;
    expect(state("2019-12-31")).toBe("not_applicable");
    expect(state("2020-01-01")).toBe("resolved");
    expect(state("2020-12-31")).toBe("resolved");
    expect(state("2021-01-01")).toBe("not_applicable");
    expect(evaluate(dated, "synthetic.dated", {}, { on: "2021-01-01" }).trace.reason).toBe(
      "outside_validity",
    );
  });

  it("is unsupported for an id no clause has", () => {
    expect(evaluate(set, "synthetic.nothing", {}, { on }).state).toBe("unsupported");
  });

  it("picks the revision in force on the date", () => {
    const rate = (id: string, valid: string, value: string) =>
      synthetic(
        id,
        `kind: parameter\nvalid: ${valid}\nparams:\n  rate: { value: ${value}, origin: derived }\n`,
      );
    const revisions = setOf(
      rate("synthetic.rate", "{ from: 2020-01-01, to: 2022-01-01 }", "10 %"),
      rate("synthetic.rate@2022-01-01", "{ from: 2022-01-01 }", "12 %"),
    );
    expect(evaluate(revisions, "synthetic.rate", {}, { on: "2021-12-31" }).value).toEqual({
      rate: "10 %",
    });
    const later = evaluate(revisions, "synthetic.rate", {}, { on: "2022-01-01" });
    expect(later.value).toEqual({ rate: "12 %" });
    expect(later.trace.clause).toBe("synthetic.rate@2022-01-01");
  });

  it("refuses a date that is not one", () => {
    expect(() => evaluate(set, "synthetic.allowance", {}, { on: "30/06/2024" })).toThrow(
      "is not a date",
    );
  });
});

describe("exceptions", () => {
  const general = synthetic(
    "synthetic.fee",
    "params:\n  fee: { value: 20.00 EUR, origin: derived }\noutput:\n  due: fee\n",
  );
  const exception = (id: string, condition: string, fee: string, parent = "synthetic.fee") =>
    synthetic(
      id,
      `exception_of: ${parent}
params:
  fee: { value: ${fee}, origin: derived }
facts:
  member: { type: Boolean, from: recorded }
  student: { type: Boolean, from: recorded }
applies_if: ${condition}
output:
  due: fee
`,
    );
  const members = exception("synthetic.fee.members", "member", "10.00 EUR");
  const students = exception("synthetic.fee.students", "student", "5.00 EUR");
  const on = "2024-01-01";

  it("replaces the clause by its applicable exception", () => {
    const set = setOf(general, members);
    const result = evaluate(set, "synthetic.fee", { member: "true" }, { on });
    expect(result.value).toEqual({ due: "10.00 EUR" });
    expect(result.trace.exceptions).toEqual([{ clause: "synthetic.fee.members", applies: "true" }]);
    expect(result.trace.replaced_by?.clause).toBe("synthetic.fee.members");
    expect(evaluate(set, "synthetic.fee", { member: "false" }, { on }).value).toEqual({
      due: "20.00 EUR",
    });
  });

  it("is incomplete while it is unknown whether an exception applies", () => {
    expect(evaluate(setOf(general, members), "synthetic.fee", {}, { on })).toMatchObject({
      state: "incomplete",
      missing: ["member"],
    });
  });

  it("is a conflict when two exceptions of the same clause apply with no order between them", () => {
    const set = setOf(general, members, students);
    expect(evaluate(set, "synthetic.fee", { member: "true", student: "true" }, { on }).state).toBe(
      "conflict",
    );
    expect(
      evaluate(set, "synthetic.fee", { member: "true", student: "false" }, { on }).value,
    ).toEqual({ due: "10.00 EUR" });
    // Load order never decides.
    expect(
      evaluate(
        setOf(students, members, general),
        "synthetic.fee",
        { member: "true", student: "true" },
        { on },
      ).state,
    ).toBe("conflict");
  });

  it("orders exceptions through exception_of: an exception of an exception wins over it", () => {
    const studentMembers = exception(
      "synthetic.fee.student-members",
      "student",
      "5.00 EUR",
      "synthetic.fee.members",
    );
    const set = setOf(general, members, studentMembers);
    expect(
      evaluate(set, "synthetic.fee", { member: "true", student: "true" }, { on }).value,
    ).toEqual({ due: "5.00 EUR" });
    expect(
      evaluate(set, "synthetic.fee", { member: "true", student: "false" }, { on }).value,
    ).toEqual({ due: "10.00 EUR" });
    expect(
      evaluate(set, "synthetic.fee", { member: "false", student: "true" }, { on }).value,
    ).toEqual({ due: "20.00 EUR" });
  });

  it("ignores an exception that is not in force on the date", () => {
    const late = synthetic(
      "synthetic.fee.late",
      "exception_of: synthetic.fee\nparams:\n  fee: { value: 1.00 EUR, origin: derived }\noutput:\n  due: fee\n",
      "2025-01-01",
    );
    expect(evaluate(setOf(general, late), "synthetic.fee", {}, { on }).value).toEqual({
      due: "20.00 EUR",
    });
    expect(evaluate(setOf(general, late), "synthetic.fee", {}, { on: "2025-01-01" }).value).toEqual(
      { due: "1.00 EUR" },
    );
  });
});

describe("trace", () => {
  it("is a deterministic graph of plain data, from the result back to the quotes", () => {
    const set = setOf(allowance);
    const facts = { base: "1234.56 EUR", resident: "true" };
    const result = evaluate(set, "synthetic.allowance", facts, { on: "2024-06-30" });
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    expect(evaluate(setOf(allowance), "synthetic.allowance", facts, { on: "2024-06-30" })).toEqual(
      result,
    );
    expect(result.trace.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(result).toMatchSnapshot();
  });

  it("changes its clause hash when the clause changes", () => {
    const hash = (text: string) => setOf(text).clauses[0]!.hash;
    expect(hash(allowance)).toBe(hash(allowance));
    expect(hash(allowance.replace("500.00 EUR", "600.00 EUR"))).not.toBe(hash(allowance));
  });
});
