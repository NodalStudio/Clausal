// What the page of the rules shows (RFC 0002 §4.3). It knows nothing of the YAML clause: a project
// that keeps its rules in tables of its own fills this model from them and calls renderPage().

/** Text where some words are marked: the same mark is put on the words of the law they come from. */
export type Text = (string | { mark: string })[];

export interface RulesPage {
  title: string;
  intro?: string;
  /** Language of the page, as in `<html lang>`. */
  language: string;
  labels?: Partial<Labels>;
  topics: Topic[];
  /** Situations known not to be covered. */
  uncovered?: { title: string; why: string; sources?: Source[] }[];
}

export interface Topic {
  id: string;
  title: string;
  /** One reviewed sentence. */
  plain?: string;
  from: string;
  /** The first day it no longer applies. */
  to?: string;
  /** The other versions of the same topic, by the id of their topic on the page. */
  versions?: { id: string; from: string }[];
  /** When the topic applies at all; it always does without it. */
  condition?: { text: Text; sources: Source[] };
  finder?: Finder;
  rules: Rule[];
  examples: Example[];
  /** Who approved this version of the rules; absent, the page says that nobody did. */
  approval?: { by: string; on: string };
}

export interface Rule {
  id: string;
  title: string;
  /** Every condition must hold; none means the rule always applies. */
  when: { label: string; values: string[]; input?: string; accepts?: string[] }[];
  gives: { label: string; value: Text }[];
  /** A question it asks a person instead of deciding, with the possible answers. */
  asks?: { question: string; answers: string[] };
  sources: Source[];
  /** What the text does not settle. */
  uncertain?: string;
}

export interface Source {
  /** How the article version reads on the page. */
  label: string;
  url?: string;
  quote: string;
  /** Language of the quote. */
  language?: string;
  marks?: string[];
}

export interface Example {
  given: { label: string; value: string }[];
  on?: string;
  result: string;
}

/**
 * The questions that lead to a rule, with the outcome of every combination of answers, "not
 * answered" included. The outcomes come from the project's own evaluation, so the page cannot
 * decide otherwise than the rules do.
 */
export interface Finder {
  inputs: { name: string; question: string; options: { value: string; label: string }[] }[];
  outcomes: Outcome[];
  /**
   * An index in `outcomes` per combination. The last input varies fastest; within an input, 0 is
   * "not answered" and n is its nth option.
   */
  table: number[];
}

export type Outcome =
  | { state: "resolved"; rule: string }
  | { state: "incomplete"; missing: string[] }
  | { state: "not_applicable" | "unsupported" | "conflict" };

export interface Labels {
  search: string;
  noMatch: string;
  topics: string;
  uncovered: string;
  find: string;
  startOver: string;
  when: string;
  always: string;
  or: string;
  gives: string;
  asks: string;
  law: string;
  uncertain: string;
  examples: string;
  given: string;
  result: string;
  on: string;
  inForceFrom: string;
  until: string;
  versions: string;
  appliesOnlyIf: string;
  approved: string;
  notApproved: string;
  setAside: string;
  thisRule: string;
  missing: string;
  notApplicable: string;
  unsupported: string;
  conflict: string;
  answerToStart: string;
}

export const ENGLISH: Labels = {
  search: "Search the rules and the law",
  noMatch: "No rule matches this search. Try an article number or a word of the law.",
  topics: "Topics",
  uncovered: "Not covered",
  find: "Find my case",
  startOver: "Start over",
  when: "When",
  always: "In every case",
  or: "or",
  gives: "Then",
  asks: "A person is asked",
  law: "What the law says",
  uncertain: "Not settled by the text",
  examples: "Examples",
  given: "Given",
  result: "Result",
  on: "On",
  inForceFrom: "In force from",
  until: "until",
  versions: "Versions",
  appliesOnlyIf: "Applies only if",
  approved: "Approved by",
  notApproved: "Not reviewed by a professional",
  setAside: "Set aside by your answers",
  thisRule: "This rule applies:",
  missing: "Still needed:",
  notApplicable: "This topic does not concern your case.",
  unsupported: "No rule covers your case.",
  conflict: "Several rules claim your case: the rules must be corrected.",
  answerToStart: "Answer a question: the rules that cannot apply are set aside.",
};
