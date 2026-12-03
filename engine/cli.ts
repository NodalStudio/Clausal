#!/usr/bin/env node
// clausal check <dir>...: loads every clause under the directories, runs the checks and the
// examples, prints one line per issue and exits 1 when there is any.

import { check } from "./check.ts";
import { readClauseFiles } from "./loader.ts";

const [command, ...dirs] = process.argv.slice(2);
if (command !== "check" || dirs.length === 0) {
  console.error("usage: clausal check <dir>...");
  process.exit(2);
}

const report = check(dirs.flatMap(readClauseFiles));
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
