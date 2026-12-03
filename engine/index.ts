// Clausal reference engine, version 0.1 (RFC 0001: kinds parameter, calculation, decision).

export { check, runExample, type CheckReport, type Issue } from "./check.ts";
export { parseClause, type Clause } from "./clause.ts";
export {
  evaluate,
  type ClauseSet,
  type Facts,
  type Result,
  type State,
  type Trace,
  type TraceNode,
} from "./evaluate.ts";
export { readClauseFiles } from "./loader.ts";
export { ClausalError, type IssueCode } from "./values.ts";
