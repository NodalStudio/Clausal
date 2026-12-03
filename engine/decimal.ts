// Exact decimals on bigint: the number is n / 10^s. No quantity is ever a JS number.

export type Dec = { n: bigint; s: number };

export const ROUND_MODES = ["half_up", "half_even", "down", "up"] as const;
export type RoundMode = (typeof ROUND_MODES)[number];

const pow10 = (e: number): bigint => 10n ** BigInt(e);
const abs = (x: bigint): bigint => (x < 0n ? -x : x);

/** Parses `-12.50`; null when the text is not a plain decimal. */
export function parseDec(text: string): Dec | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return null;
  const frac = m[3] ?? "";
  const n = BigInt(m[2] + frac);
  return { n: m[1] ? -n : n, s: frac.length };
}

/** Writes the number with exactly its scale: `{ n: 100000n, s: 2 }` is `1000.00`. */
export function formatDec(d: Dec): string {
  const digits = abs(d.n)
    .toString()
    .padStart(d.s + 1, "0");
  const int = digits.slice(0, digits.length - d.s);
  const frac = digits.slice(digits.length - d.s);
  return (d.n < 0n ? "-" : "") + int + (d.s > 0 ? "." + frac : "");
}

function align(a: Dec, b: Dec): [bigint, bigint, number] {
  const s = Math.max(a.s, b.s);
  return [a.n * pow10(s - a.s), b.n * pow10(s - b.s), s];
}

export function add(a: Dec, b: Dec): Dec {
  const [x, y, s] = align(a, b);
  return { n: x + y, s };
}

export function sub(a: Dec, b: Dec): Dec {
  const [x, y, s] = align(a, b);
  return { n: x - y, s };
}

export function mul(a: Dec, b: Dec): Dec {
  return { n: a.n * b.n, s: a.s + b.s };
}

export function neg(a: Dec): Dec {
  return { n: -a.n, s: a.s };
}

export function cmp(a: Dec, b: Dec): -1 | 0 | 1 {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** Moves the decimal point: shift(1, -2) is 0.01. */
export function shift(a: Dec, places: number): Dec {
  const s = a.s - places;
  return s >= 0 ? { n: a.n, s } : { n: a.n * pow10(-s), s: 0 };
}

/** True when dividing any decimal by `d` gives a decimal: its digits hold no prime but 2 and 5. */
export function dividesExactly(d: Dec): boolean {
  let n = abs(d.n);
  if (n === 0n) return false;
  for (const p of [2n, 5n]) while (n % p === 0n) n /= p;
  return n === 1n;
}

/** a / b when the quotient is a decimal, on at least a's scale; null otherwise, or when b is zero. */
export function divExact(a: Dec, b: Dec): Dec | null {
  if (b.n === 0n) return null;
  // a / b = (a.n * 10^b.s) / (b.n * 10^a.s), reduced; a decimal iff the denominator is 2^i * 5^j.
  let num = a.n * pow10(b.s);
  let den = b.n * pow10(a.s);
  if (den < 0n) [num, den] = [-num, -den];
  const g = gcd(abs(num), den);
  num /= g;
  den /= g;
  let twos = 0;
  let fives = 0;
  for (; den % 2n === 0n; den /= 2n) twos += 1;
  for (; den % 5n === 0n; den /= 5n) fives += 1;
  if (den !== 1n) return null;
  const s = Math.max(twos, fives);
  const exact = { n: num * 2n ** BigInt(s - twos) * 5n ** BigInt(s - fives), s };
  return s >= a.s ? exact : { n: exact.n * pow10(a.s - s), s: a.s };
}

function gcd(x: bigint, y: bigint): bigint {
  while (y !== 0n) [x, y] = [y, x % y];
  return x === 0n ? 1n : x;
}

/**
 * a / b rounded to a multiple of `step`, computed on the exact quotient. Halves go away from
 * zero with `half_up`; `down` is towards zero, `up` away from it. Null when b is zero.
 */
export function divRound(a: Dec, b: Dec, mode: RoundMode, step: Dec): Dec | null {
  if (b.n === 0n) return null;
  let num = a.n * pow10(b.s + step.s);
  let den = b.n * step.n * pow10(a.s);
  if (den < 0n) [num, den] = [-num, -den];
  const sign = num < 0n ? -1n : 1n;
  let q = num / den;
  const twice = 2n * abs(num - q * den);
  const away =
    twice === 0n
      ? false
      : mode === "up"
        ? true
        : mode === "down"
          ? false
          : twice > den || (twice === den && (mode === "half_up" || q % 2n !== 0n));
  if (away) q += sign;
  return { n: q * step.n, s: step.s };
}

export const ONE: Dec = { n: 1n, s: 0 };
