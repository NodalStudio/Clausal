// The engine's only I/O: reading the clause files of a directory from disk.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Every `.yaml` / `.yml` file under `dir`, in path order, with its content. */
export function readClauseFiles(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((name) => join(dir, name))
    .map((file) => ({ file, text: readFileSync(file, "utf8") }));
}
