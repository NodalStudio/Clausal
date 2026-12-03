import { describe, expect, it } from "vitest";
import {
  add,
  cmp,
  type Dec,
  dividesExactly,
  divExact,
  divRound,
  formatDec,
  mul,
  parseDec,
  sub,
} from "../decimal.ts";

const d = (text: string): Dec => parseDec(text)!;
const f = (x: Dec | null): string | null => x && formatDec(x);

describe("exact decimals", () => {
  it("reads and writes a number with its scale", () => {
    expect(formatDec(d("1500.00"))).toBe("1500.00");
    expect(formatDec(d("-0.05"))).toBe("-0.05");
    expect(parseDec("1e3")).toBeNull();
    expect(parseDec("1.")).toBeNull();
  });

  it("adds, subtracts and multiplies without binary floating point", () => {
    expect(f(add(d("0.1"), d("0.2")))).toBe("0.3");
    expect(f(sub(d("1500.00"), d("1000")))).toBe("500.00");
    expect(f(mul(d("100000.00"), d("0.01")))).toBe("1000.0000");
    expect(f(mul(d("12345678901234567890.12"), d("3")))).toBe("37037036703703703670.36");
  });

  it("compares across scales", () => {
    expect(cmp(d("1000.00"), d("1000.0000"))).toBe(0);
    expect(cmp(d("-1"), d("0.5"))).toBe(-1);
  });

  it("divides exactly or not at all", () => {
    expect(f(divExact(d("100.00"), d("4")))).toBe("25.00");
    expect(f(divExact(d("1"), d("8")))).toBe("0.125");
    expect(f(divExact(d("-9"), d("0.3")))).toBe("-30");
    expect(divExact(d("100"), d("3"))).toBeNull();
    expect(divExact(d("1"), d("0"))).toBeNull();
    expect(dividesExactly(d("0.04"))).toBe(true);
    expect(dividesExactly(d("12"))).toBe(false);
  });

  it("rounds the exact quotient to a step", () => {
    const one = d("1");
    expect(f(divRound(d("100"), d("3"), "half_up", d("0.01")))).toBe("33.33");
    expect(f(divRound(d("200"), d("3"), "half_up", d("0.01")))).toBe("66.67");
    expect(f(divRound(d("0.125"), one, "half_up", d("0.01")))).toBe("0.13");
    expect(f(divRound(d("0.125"), one, "half_even", d("0.01")))).toBe("0.12");
    expect(f(divRound(d("0.135"), one, "half_even", d("0.01")))).toBe("0.14");
    expect(f(divRound(d("-0.125"), one, "half_up", d("0.01")))).toBe("-0.13");
    expect(f(divRound(d("1.239"), one, "down", d("0.01")))).toBe("1.23");
    expect(f(divRound(d("-1.231"), one, "up", d("0.01")))).toBe("-1.24");
    expect(f(divRound(d("1.23"), one, "up", d("0.01")))).toBe("1.23");
    expect(f(divRound(d("1237"), one, "half_up", d("5")))).toBe("1235");
    expect(f(divRound(d("1238"), one, "half_up", d("0.05")))).toBe("1238.00");
    expect(divRound(one, d("0"), "half_up", one)).toBeNull();
  });
});
