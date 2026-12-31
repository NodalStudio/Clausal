#!/usr/bin/env node
// clausal check <dir>...: loads every clause under the directories, runs the checks and the
// examples, prints one line per issue and exits 1 when there is any.
// clausal page <out.html> <dir>...: the same checks, then the page of the rules (RFC 0002 §4.3).

import { writeFileSync } from "node:fs";
import { pageOf } from "../review/from-clauses.ts";
import { renderPage } from "../review/render.ts";
import { check } from "./check.ts";
import { readClauseFiles } from "./loader.ts";

const [command, ...rest] = process.argv.slice(2);
const out = command === "page" ? rest.shift() : undefined;
if ((command !== "check" && !out?.endsWith(".html")) || rest.length === 0) {
  console.error("usage: clausal check <dir>... | clausal page <out.html> <dir>...");
  process.exit(2);
}

const report = check(rest.flatMap(readClauseFiles));
for (const issue of report.issues) {
  console.error(
    `${issue.file}: [${issue.code}] ${issue.clause ? `${issue.clause}: ` : ""}${issue.message}`,
  );
}
const summary = `${report.set.clauses.length} clause(s), ${report.examples} example(s)`;
if (report.issues.length > 0) {
  console.error(`${summary}: ${report.issues.length} issue(s)`);
  process.exit(1);
}
console.log(`${summary}: ok`);
if (out) {
  const intro = "Examples of rules written as clauses. Nobody maintains them: read the source.";
  writeFileSync(out, renderPage(pageOf(report.set, "Rules of the law", intro)));
  console.log(out);
}
