// The page's behaviour: the questions that set rules aside, and the search. Every outcome was
// computed when the page was generated; nothing here decides anything.
"use strict";
const labels = JSON.parse(document.getElementById("labels").textContent);

for (const form of document.querySelectorAll("form.finder")) {
  const finder = JSON.parse(form.querySelector("script").textContent);
  const topic = form.closest(".topic");
  const status = form.querySelector(".outcome");
  const reset = form.querySelector("button");
  const question = Object.fromEntries(finder.inputs.map((i) => [i.name, i.question]));

  const update = () => {
    const answers = {};
    let index = 0;
    for (const input of finder.inputs) {
      const field = form.querySelector(`fieldset[data-input="${input.name}"]`);
      const value = field.querySelector("input:checked")?.value;
      if (value !== undefined) answers[input.name] = value;
      index =
        index * (input.options.length + 1) + 1 + input.options.findIndex((o) => o.value === value);
    }
    const outcome = finder.outcomes[finder.table[index]];
    const started = Object.keys(answers).length > 0;
    reset.hidden = !started;
    form.dataset.state = started ? outcome.state : "";

    for (const field of form.querySelectorAll("fieldset"))
      field.classList.toggle(
        "needed",
        started && outcome.state === "incomplete" && outcome.missing.includes(field.dataset.input),
      );
    const closed = ["not_applicable", "unsupported"].includes(outcome.state);
    for (const [id, rule] of Object.entries(finder.rules)) {
      const possible = Object.entries(rule.when).every(
        ([name, accepts]) => answers[name] === undefined || accepts.includes(answers[name]),
      );
      const card = [...topic.querySelectorAll(".rule")].find((r) => r.dataset.rule === id);
      card.classList.toggle("aside", started && (closed || !possible));
      card.classList.toggle("applies", outcome.state === "resolved" && outcome.rule === id);
      card.title = started && (closed || !possible) ? labels.setAside : "";
    }

    status.replaceChildren();
    if (!started) status.append(labels.answerToStart);
    else if (outcome.state === "resolved") {
      const link = document.createElement("a");
      link.href = `#${topic.id}/${outcome.rule}`;
      link.textContent = finder.rules[outcome.rule].title;
      const { gives } = finder.rules[outcome.rule];
      status.append(`${labels.thisRule} `, link, gives ? `. ${gives}` : "");
    } else if (outcome.state === "incomplete")
      status.append(`${labels.missing} ${outcome.missing.map((n) => question[n]).join(", ")}`);
    else
      status.append(
        { not_applicable: labels.notApplicable, unsupported: labels.unsupported }[outcome.state] ??
          labels.conflict,
      );
  };
  form.addEventListener("change", update);
  form.addEventListener("reset", () => setTimeout(update));
  form.addEventListener("submit", (e) => e.preventDefault());
}

const plain = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const search = document.getElementById("search");
search.addEventListener("input", () => {
  const words = plain(search.value).split(/\s+/).filter(Boolean);
  const matches = (el) => {
    const content = plain(el.textContent);
    return words.every((w) => content.includes(w));
  };
  let shown = 0;
  for (const topic of document.querySelectorAll(".topic")) {
    const heading = matches(topic.querySelector("header"));
    let some = heading;
    for (const rule of topic.querySelectorAll(".rule")) {
      const keep = heading || matches(rule);
      rule.hidden = !keep;
      some ||= keep;
    }
    topic.hidden = !some;
    topic.classList.toggle("searched", words.length > 0 && !heading);
    document.querySelector(`.index a[href="#${CSS.escape(topic.id)}"]`).parentElement.hidden =
      !some;
    if (some) shown += 1;
  }
  document.getElementById("no-match").hidden = shown > 0;
});
