// The page of the rules as one HTML file that needs no network: the model in, the document out.

import { readFileSync } from "node:fs";
import {
  ENGLISH,
  type Labels,
  type Rule,
  type RulesPage,
  type Source,
  type Text,
  type Topic,
} from "./model.ts";

const asset = (name: string): Buffer => readFileSync(new URL(name, import.meta.url));
const font = (family: string, file: string, weights: string): string =>
  `@font-face{font-family:"${family}";font-weight:${weights};font-display:swap;src:url(data:font/woff2;base64,${asset(`fonts/${file}`).toString("base64")}) format("woff2")}`;

const ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ENTITIES[c]!);
const text = (t: Text): string =>
  t
    .map((part) => (typeof part === "string" ? esc(part) : `<mark>${esc(part.mark)}</mark>`))
    .join("");

const plainText = (t: Text): string => t.map((p) => (typeof p === "string" ? p : p.mark)).join("");

/** The quote, its marked words highlighted. */
function quoted(source: Source): string {
  let html = esc(source.quote);
  for (const word of source.marks ?? []) html = html.replace(esc(word), (w) => `<mark>${w}</mark>`);
  return html;
}

export function renderPage(page: RulesPage): string {
  const labels: Labels = { ...ENGLISH, ...page.labels };
  const day = (iso: string): string =>
    new Intl.DateTimeFormat(page.language, { dateStyle: "long", timeZone: "UTC" }).format(
      new Date(`${iso}T00:00:00Z`),
    );

  const law = (sources: Source[]): string =>
    `<aside class="law" aria-label="${esc(labels.law)}">${sources
      .map((s) => {
        const name = s.url
          ? `<a href="${esc(s.url)}" rel="noreferrer">${esc(s.label)}</a>`
          : esc(s.label);
        return `<figure><blockquote${s.language ? ` lang="${esc(s.language)}"` : ""}>${quoted(s)}</blockquote><figcaption>${name}</figcaption></figure>`;
      })
      .join("")}</aside>`;

  const rule = (topic: Topic, r: Rule): string => {
    const when = r.when
      .map(
        (c) =>
          `<dt>${esc(c.label)}</dt><dd>${c.values.map(esc).join(` <i>${esc(labels.or)}</i> `)}</dd>`,
      )
      .join("");
    const gives = r.gives.map((g) => `<dt>${esc(g.label)}</dt><dd>${text(g.value)}</dd>`).join("");
    return `<article class="rule" id="${esc(topic.id)}/${esc(r.id)}" data-rule="${esc(r.id)}">
<div class="does"><h3><a href="#${esc(topic.id)}/${esc(r.id)}">${esc(r.title)}</a></h3>
<div class="body"><section class="when"><h4>${esc(labels.when)}</h4>${when ? `<dl>${when}</dl>` : `<p>${esc(labels.always)}</p>`}</section>
${gives ? `<section class="gives"><h4>${esc(labels.gives)}</h4><dl>${gives}</dl></section>` : ""}
${r.asks ? `<section class="asks"><h4>${esc(labels.asks)}</h4><p>${esc(r.asks.question)}</p><ul>${r.asks.answers.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></section>` : ""}
${r.uncertain ? `<section class="uncertain"><h4>${esc(labels.uncertain)}</h4><p>${esc(r.uncertain)}</p></section>` : ""}
</div></div>${law(r.sources)}</article>`;
  };

  const finder = (topic: Topic): string => {
    if (!topic.finder) return "";
    const data = {
      ...topic.finder,
      rules: Object.fromEntries(
        topic.rules.map((r) => [
          r.id,
          {
            title: r.title,
            gives: r.gives.map((g) => `${g.label}: ${plainText(g.value)}`).join(", "),
            when: Object.fromEntries(
              r.when.flatMap((c) => (c.input ? [[c.input, c.accepts ?? []]] : [])),
            ),
          },
        ]),
      ),
    };
    const fields = topic.finder.inputs
      .map((input) => {
        const name = `${esc(topic.id)}:${esc(input.name)}`;
        const options = input.options
          .map(
            (o) =>
              `<label><input type="radio" name="${name}" value="${esc(o.value)}"><span>${esc(o.label)}</span></label>`,
          )
          .join("");
        return `<fieldset data-input="${esc(input.name)}"><legend>${esc(input.question)}</legend><div class="options">${options}</div></fieldset>`;
      })
      .join("");
    return `<form class="finder" autocomplete="off"><div class="finder-head"><h3>${esc(labels.find)}</h3><button type="reset" hidden>${esc(labels.startOver)}</button></div>${fields}<p class="outcome" role="status">${esc(labels.answerToStart)}</p><script type="application/json">${json(data)}</script></form>`;
  };

  const topicHtml = (t: Topic): string => {
    const versions = [...(t.versions ?? []), { id: t.id, from: t.from }].toSorted((a, b) =>
      a.from < b.from ? -1 : 1,
    );
    const examples = t.examples
      .map(
        (e) =>
          `<tr><td>${[...e.given.map((g) => `${esc(g.label)}: ${esc(g.value)}`), ...(e.on ? [`${esc(labels.on)} ${esc(day(e.on))}`] : [])].join("<br>")}</td><td>${esc(e.result)}</td></tr>`,
      )
      .join("");
    return `<section class="topic" id="${esc(t.id)}">
<header><h2>${esc(t.title)}</h2>
${t.plain ? `<p class="plain">${esc(t.plain)}</p>` : ""}
<p class="facts"><span>${esc(labels.inForceFrom)} ${esc(day(t.from))}${t.to ? ` ${esc(labels.until)} ${esc(day(t.to))}` : ""}</span>
<span class="${t.approval ? "approved" : "pending"}">${t.approval ? `${esc(labels.approved)} ${esc(t.approval.by)}, ${esc(day(t.approval.on))}` : esc(labels.notApproved)}</span></p>
${versions.length > 1 ? `<nav class="versions" aria-label="${esc(labels.versions)}"><ol>${versions.map((v) => `<li><a href="#${esc(v.id)}"${v.id === t.id ? ' aria-current="true"' : ""}>${esc(day(v.from))}</a></li>`).join("")}</ol></nav>` : ""}
</header>
${finder(t)}
${t.condition ? `<div class="condition"><div class="does"><h4>${esc(labels.appliesOnlyIf)}</h4><p>${text(t.condition.text)}</p></div>${law(t.condition.sources)}</div>` : ""}
${t.rules.map((r) => rule(t, r)).join("\n")}
${examples ? `<details class="examples"><summary>${esc(labels.examples)} (${t.examples.length})</summary><table><thead><tr><th scope="col">${esc(labels.given)}</th><th scope="col">${esc(labels.result)}</th></tr></thead><tbody>${examples}</tbody></table></details>` : ""}
</section>`;
  };

  const uncovered = page.uncovered?.length
    ? `<section class="topic uncovered" id="not-covered"><header><h2>${esc(labels.uncovered)}</h2></header>${page.uncovered
        .map(
          (u) =>
            `<article class="rule"><div class="does"><h3>${esc(u.title)}</h3><p>${esc(u.why)}</p></div>${law(u.sources ?? [])}</article>`,
        )
        .join("")}</section>`
    : "";

  return `<!DOCTYPE html>
<html lang="${esc(page.language)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)}</title>
<style>${font("Public Sans", "public-sans.woff2", "100 900")}${font("STIX Two Text", "stix-two-text.woff2", "400 700")}
${asset("page.css").toString("utf8")}</style>
</head>
<body>
<header class="top"><div><h1>${esc(page.title)}</h1>${page.intro ? `<p>${esc(page.intro)}</p>` : ""}</div>
<label class="search"><span>${esc(labels.search)}</span><input type="search" id="search"></label></header>
<div class="layout">
<nav class="index" aria-label="${esc(labels.topics)}"><h2>${esc(labels.topics)}</h2><ul>
${page.topics.map((t) => `<li><a href="#${esc(t.id)}">${esc(t.title)}</a></li>`).join("\n")}
${uncovered ? `<li class="uncovered"><a href="#not-covered">${esc(labels.uncovered)} (${page.uncovered!.length})</a></li>` : ""}
</ul></nav>
<main>
${page.topics.map(topicHtml).join("\n")}
${uncovered}
<p class="no-match" id="no-match" hidden>${esc(labels.noMatch)}</p>
</main>
</div>
<script type="application/json" id="labels">${json(labels)}</script>
<script>${asset("page.js").toString("utf8")}</script>
</body>
</html>
`;
}

/** JSON that can sit inside a script element. */
const json = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");
