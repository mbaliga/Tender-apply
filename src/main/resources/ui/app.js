"use strict";
// The key stands after the #. It is kept for this tab only, so a reload still works.
const key = location.hash.slice(1) || sessionStorage.getItem("key") || "";
sessionStorage.setItem("key", key);
history.replaceState(null, "", "/");

let state = null;
let view = { page: "tenders" };
let sayTimer = 0;

/** Makes an element. Text always goes in as text, never as markup, because tenders are written by strangers. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
    else if (name === "class") node.className = value;
    else node.setAttribute(name, value === true ? "" : value);
  }
  node.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}
const button = (words, onclick, cls = "quiet", more = {}) => el("button", { type: "button", class: cls, onclick, ...more }, words);

function say(words, stay) {
  const box = document.getElementById("say");
  box.textContent = words || "";
  clearTimeout(sayTimer);
  if (words && !stay) sayTimer = setTimeout(() => { box.textContent = ""; }, 7000);
}

async function call(name, body, query) {
  let answer;
  try {
    const url = "/api/" + name + (query ? "?" + new URLSearchParams(query) : "");
    const response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "X-Key": key },
      body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    });
    answer = await response.json();
    if (!response.ok) { say(answer.say, true); return false; }
  } catch {
    say("Tender Docket has stopped. Open it again.", true);
    return false;
  }
  state = answer;
  say(answer.say, name === "export");
  draw(name === "company" ? {} : unsaved());
  return true;
}

function go(next) {
  view = next;
  say("");
  draw();
  window.scrollTo(0, 0);
  document.getElementById("main").focus();
}

/** "1250000" as ₹12,50,000. */
const rupees = (value) => "₹" + Number(value).toLocaleString("en-IN");
/** A date and time as people write them. Anything else stays as it is. */
const when = (text) => /^\d{4}-\d\d-\d\dT/.test(text)
  ? new Date(text).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }) : text;
const day = (text) => new Date(text + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const some = (...parts) => parts.filter(Boolean).join("  /  ");

function pick(words, props, onfile) {
  const input = el("input", { type: "file", ...props, onchange: async () => {
    for (const file of [...input.files]) await onfile(file);
    input.value = "";
  } });
  return el("label", { class: "file" }, words, input);
}

function field(label, input, cls = "") { return el("label", { class: "field " + cls }, label, input); }

const values = (form) => Object.fromEntries(new FormData(form));

function form(fields, submit, onsubmit, cancel) {
  return el("form", { onsubmit: (e) => { e.preventDefault(); onsubmit(values(e.target)); } }, fields,
    el("div", { class: "row wide" }, el("button", { class: "act" }, submit), cancel && button("Cancel", cancel)));
}

// Tenders

function days(t) {
  if (t.daysLeft === null) return el("div", { class: "days word soft" }, "No date");
  if (t.daysLeft < 0) return el("div", { class: "days word soft" }, "Closed");
  if (t.daysLeft === 0) return el("div", { class: "days word near" }, "Today");
  return el("div", { class: "days" + (t.daysLeft <= 3 ? " near" : "") }, String(t.daysLeft), el("span", {}, t.daysLeft === 1 ? "day left" : "days left"));
}

function docketWords(t) {
  if (!t.docket) return null;
  if (t.docket.blocking) return el("p", {}, `Docket: ${t.docket.blocking} to get ready`);
  return el("p", { class: "good" }, "Docket: only your part is left");
}

function tenderRow(t, why) {
  return el("button", { type: "button", class: "tender", onclick: () => go({ page: "tender", key: t.key }) },
    days(t),
    el("div", {},
      el("div", { class: "title" }, t.title),
      el("p", { class: "soft" }, some(t.issuer, t.place, t.value && rupees(t.value)) || "No other details"),
      t.changes.length > 0 && el("p", { class: "near" }, "Changed: " + [...new Set(t.changes.map((c) => c.what.toLowerCase()))].join(", ")),
      why && el("p", { class: "soft" }, t.against.join(" ")),
      docketWords(t)));
}

function typed(t) {
  return [
    field("Title", el("input", { name: "title", required: true, value: t?.title }), "wide"),
    field("Reference", el("input", { name: "reference", value: t?.reference })),
    field("Issuer", el("input", { name: "issuer", value: t?.issuer })),
    field("Place", el("input", { name: "place", value: t?.place })),
    field("Value in rupees", el("input", { name: "value", value: t?.value, placeholder: "12 lakh" })),
    field("Closes", el("input", { name: "closes", type: "datetime-local", value: t?.closes?.slice(0, 16) })),
  ];
}

function adding() {
  const close = () => { view.add = null; draw(); };
  if (view.add === "paste") return form([field("The alert's text", el("textarea", { name: "text", required: true }), "wide")], "Read it",
    async (v) => { view.add = null; if (!await call("tender-text", v)) view.add = "paste"; }, close);
  if (view.add === "type") return form(typed(), "Add tender", async (v) => { view.add = null; if (!await call("tender", v)) view.add = "type"; }, close);
  return el("div", { class: "row" },
    pick("Add alerts or notices", { multiple: true, accept: ".pdf,.eml,.txt,.html,.htm" }, (f) => call("tender-file", f, { name: f.name })),
    button("Paste an alert", () => { view.add = "paste"; draw(); }),
    button("Type one in", () => { view.add = "type"; draw(); }));
}

function tenders() {
  const open = state.tenders.filter((t) => !t.hidden && !(t.daysLeft < 0));
  const fits = open.filter((t) => t.fits || t.docket);
  const rest = open.filter((t) => !t.fits && !t.docket);
  const away = state.tenders.filter((t) => t.hidden || t.daysLeft < 0);
  const headline = fits.length ? `${fits.length} ${fits.length === 1 ? "tender fits" : "tenders fit"} what you bid for` : state.tenders.length ? "Nothing fits what you bid for yet" : "Add your first tender alert";
  return [
    el("h1", {}, headline), adding(),
    fits.length > 0 && el("section", { class: "list" }, el("h2", {}, "Closing soonest"), fits.map((t) => tenderRow(t))),
    rest.length > 0 && el("section", {}, el("h2", {}, "Doesn't fit", el("small", {}, String(rest.length))), rest.map((t) => tenderRow(t, true))),
    away.length > 0 && el("section", {}, el("h2", {}, "Closed or put away", el("small", {}, String(away.length))), view.away
      ? away.map((t) => tenderRow(t)) : button("Show them", () => { view.away = true; draw(); })),
  ];
}

// One tender and its docket

const COVERS = { ELIGIBILITY: "Eligibility", TECHNICAL: "Technical", DECLARATIONS: "Declarations", FINANCIAL: "Financial" };
const STATES = {
  READY: ["Ready", "good"], MISSING: ["Missing", "near"], EXPIRES_TOO_SOON: ["Runs out too soon", "near"],
  TO_CHECK: ["To check", ""], THEIRS: ["Yours to do", "soft"], NOT_NEEDED: ["Not needed", "soft"],
};

function item(t, i) {
  const [words, cls] = i.state === "TO_CHECK" && !i.file ? ["To fill", "near"] : STATES[i.state];
  const at = { key: t.key, item: i.id };
  const off = i.state === "NOT_NEEDED";
  return el("div", { class: "item" + (off ? " off" : "") },
    el("div", { class: cls }, words),
    el("div", { class: "name" }, i.title, i.onlyIf && el("small", {}, "Only if " + i.onlyIf), i.file && el("small", {}, i.file)),
    el("div", { class: "do" },
      !off && i.kind === "FORM" && i.file && button(i.state === "READY" ? "Uncheck" : "I've checked it", () => call("checked", { ...at, on: i.state !== "READY" })),
      !off && pick(i.file ? "Other file" : "Add file", { "aria-label": `File for ${i.title}` }, (f) => call("attach", f, { ...at, name: f.name })),
      i.own ? button("Remove", () => call("drop-own", { key: t.key, title: i.title }), "quiet", { "aria-label": `Remove ${i.title}` })
        : button(off ? "Needed" : "Not needed", () => call("needed", { ...at, on: off }), "quiet", { "aria-label": `${i.title}: ${off ? "needed" : "not needed"}` })));
}

function docket(t) {
  if (!t.docket) return el("div", { class: "row" }, button("Start the docket", () => call("start", { key: t.key }), "act"));
  const left = t.docket.blocking;
  return [
    el("div", { class: "row" }, button("Save the docket folder", () => call("export", { key: t.key }), "act"),
      el("span", { class: left ? "" : "good" }, left ? `${left} still to get ready` : "Only your part is left")),
    Object.entries(COVERS).map(([cover, title]) => el("section", {},
      el("h2", {}, title, cover === "FINANCIAL" && el("small", {}, "Prices go here and nowhere else")),
      t.docket.items.filter((i) => i.cover === cover).map((i) => item(t, i)))),
    el("h2", {}, "Something else this tender asks for"),
    form([field("What it is", el("input", { name: "title", required: true }))], "Add to the docket", (v) => call("own", { key: t.key, title: v.title })),
  ];
}

function tender() {
  const t = state.tenders.find((x) => x.key === view.key);
  if (!t) return tenders();
  const back = button("‹ Tenders", () => go({ page: "tenders" }));
  if (view.edit) return [back, el("h1", {}, "Correct the details"), form(typed(t), "Save", async (v) => {
    const before = new Set(state.tenders.map((x) => x.key));
    if (!await call("tender", { ...v, key: t.key })) return;
    view = { page: "tender", key: state.tenders.find((x) => !before.has(x.key))?.key ?? t.key };
    draw();
  }, () => { view.edit = false; draw(); })];
  return [
    back, el("h1", {}, t.title),
    el("p", {}, some(t.issuer, t.place, t.value && rupees(t.value))),
    el("p", { class: t.daysLeft !== null && t.daysLeft <= 3 ? "near" : "" }, t.closes ? `Closes ${t.closesSaid}` : "No closing date yet. Look it up first."),
    el("p", { class: "soft" }, some(t.reference, "From " + t.seenIn)),
    t.changes.map((c) => el("p", { class: "near" }, `${c.what} changed from ${when(c.before)} to ${when(c.after)}`)),
    el("p", { class: "soft" }, [...t.against, ...t.because, ...t.unknown].join(" ")),
    el("div", { class: "row" }, button("Correct the details", () => { view.edit = true; draw(); }),
      button(t.hidden ? "Bring back" : "Put away", () => call("hide", { key: t.key, on: !t.hidden }))),
    docket(t),
  ];
}

// Company

function company() {
  const groups = [...new Set(state.company.map((f) => f.group))];
  const missing = state.companyMissing;
  const input = (f) => f.type === "CHOICE"
    ? el("select", { name: f.id }, el("option", { value: "" }, ""), f.choices.map((c) => el("option", { value: c, selected: c === f.value }, c)))
    : el("input", { name: f.id, value: f.value, type: f.type === "DATE" ? "date" : f.type === "EMAIL" ? "email" : "text" });
  const until = el("input", { type: "date" });
  const kind = el("select", {}, state.paperKinds.map((k) => el("option", { value: k.kind }, k.title)));
  return [
    el("h1", {}, missing.length ? "Your company" : "Your company is ready for any docket"),
    missing.length > 0 && el("p", { class: "soft" }, "Still needed: " + missing.join(", ")),
    el("form", { onsubmit: (e) => { e.preventDefault(); call("company", values(e.target)); } },
      groups.map((g) => [el("h2", { class: "wide" }, g), state.company.filter((f) => f.group === g).map((f) => field(f.label, input(f)))]),
      el("div", { class: "row wide" }, el("button", { class: "act" }, "Save"))),
    el("h2", {}, "Papers"),
    state.papers.map((p) => el("div", { class: "item" },
      el("div", { class: p.over ? "near" : "soft" }, p.over ? "Expired" : p.validUntil ? "Until " + day(p.validUntil) : "No expiry"),
      el("div", { class: "name" }, p.title, el("small", {}, p.file)),
      el("div", { class: "do" }, button("Remove", () => call("drop-paper", { file: p.file }), "quiet", { "aria-label": `Remove ${p.title}` })))),
    el("form", { class: "under" }, field("Kind of paper", kind), field("Expires, if it does", until),
      el("div", { class: "row wide" }, pick("Add this paper's file", {}, (f) => call("paper", f, { name: f.name, kind: kind.value, title: kind.selectedOptions[0].textContent, until: until.value })))),
  ];
}

// What they bid for

function rule() {
  const r = state.rule;
  const list = (text) => text.split(",").map((s) => s.trim()).filter(Boolean);
  const words = (label, name, hint) => field(label, el("input", { name, value: r[name].join(", "), placeholder: hint }), "wide");
  return [
    el("h1", {}, "What you bid for"), el("p", { class: "soft" }, "Put a comma between words. Leave a line empty to allow anything."),
    form([
      words("Any of these words", "anyOf", "street lighting, electrical"), words("None of these words", "noneOf", "supply"), words("Places", "places", "Hyderabad, Warangal"),
      field("Lowest value", el("input", { name: "from", value: r.from, placeholder: "5 lakh" })), field("Highest value", el("input", { name: "upTo", value: r.upTo, placeholder: "2 crore" })),
      field("Fewest days left", el("input", { name: "minDaysLeft", type: "number", min: 0, max: 365, value: r.minDaysLeft })),
    ], "Save", async (v) => {
      if (await call("rule", { ...v, anyOf: list(v.anyOf), noneOf: list(v.noneOf), places: list(v.places) })) go({ page: "tenders" });
    }),
  ];
}

const PAGES = { tenders: ["Tenders", tenders], tender: [null, tender], rule: ["What you bid for", rule], company: ["Company", company] };

/** What was typed in the page's named boxes and not saved yet, so that adding a file doesn't lose it. */
function unsaved() {
  const typed = {};
  for (const box of document.querySelectorAll("main form [name]")) {
    const before = box.tagName === "SELECT" ? [...box.options].find((o) => o.defaultSelected)?.value ?? "" : box.defaultValue;
    if (box.value !== before) typed[box.name] = box.value;
  }
  return typed;
}

function draw(typed = {}) {
  if (!state) return;
  document.getElementById("nav").replaceChildren(...Object.entries(PAGES).filter(([, [words]]) => words).map(([page, [words]]) =>
    button(words, () => go({ page }), "", { "aria-current": page === view.page || (page === "tenders" && view.page === "tender") ? "page" : null })));
  document.getElementById("main").replaceChildren(...PAGES[view.page][1]().flat(9).filter(Boolean));
  if (view.page === "company") for (const [name, value] of Object.entries(typed)) document.querySelector(`main form [name="${name}"]`).value = value;
}

call("state");
