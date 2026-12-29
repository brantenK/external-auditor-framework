/*
 * External Auditor Framework: records and letters that cover the whole audit file.
 *
 * Classic browser script (no modules, no build step) that attaches window.EAF_FILE_RECORDS.
 * It describes service organisations, tests of controls, control weaknesses, other information and
 * reportable irregularities, draws their forms, and lists which fields only an auditor may decide.
 * engine/file_records.py checks the same choices, and a test keeps the two the same.
 */
(function (root) {
  "use strict";

  const SIGNIFICANCE = ["Undecided", "Significant", "Other", "Not a deficiency"];
  const REPORT_TYPES = ["None", "Type 1", "Type 2"];
  const OTHER_INFORMATION_RESULTS = ["Not yet read", "Nothing to report", "Inconsistency or misstatement found", "None received"];
  const TEST_RESULTS = ["Worked as designed", "Did not work as designed"];
  const RI_CONCLUSIONS = ["No matter came to our attention", "Matters recorded and decided"];
  const RI_DECISIONS = ["Under consideration", "Reportable", "Not reportable"];
  const RI_LIMBS = { loss: "Material financial loss", fraud: "Fraud or theft", duty: "Material breach of fiduciary duty" };
  const RI_OUTCOMES = { none: "None took place", stopped: "No longer taking place, and adequate steps were taken", continuing: "Continuing" };

  // [key, label, kind, extra]. Kinds: text, area, date, number, select, checks, flag.
  const FIELDS = {
    letterDetails: [
      ["address", "Address of the entity", "area"], ["registrationNumber", "Registration number"],
      ["reportAddressee", "Who the audit report is for", "text", "e.g. the shareholders"], ["governanceBody", "Governing body", "text", "e.g. directors, trustees, members"],
      ["managementAddressee", "Management letter goes to", "text", "Name and position"], ["firmAddress", "Address of the audit firm", "area"],
      ["feeBasis", "Basis for the fee", "area"], ["otherServices", "Other services the firm provides", "area", "And how independence is protected"],
      ["workOfOthers", "Experts, other auditors, internal audit", "area"], ["publicInterestEntity", "Public interest entity", "flag"],
    ],
    serviceOrganisations: [
      ["name", "Provider"], ["service", "What it does", "text", "e.g. monthly payroll"], ["sections", "Accounts affected", "text", "e.g. 550, 347"],
      ["significance", "Why it matters to the audit", "area"], ["understanding", "How its controls, and the entity's checks on it, were understood", "area"],
      ["reportType", "Report on its controls", "select", REPORT_TYPES], ["reportPeriod", "Date or period of that report"], ["reportAuditor", "Auditor of that report"],
      ["userControls", "Controls the entity must run itself", "area"], ["gapWork", "Other evidence obtained", "area", "A Type 1 report doesn't show that controls worked during the year"],
      ["evidenceRef", "Evidence"], ["conclusion", "Conclusion", "area"],
    ],
    controlTest: [
      ["testPerformed", "Test done", "area", "How the control was reperformed or inspected"], ["testPeriod", "Period covered", "text", "The control has to be tested for the period relied on"],
      ["population", "Times the control ran", "number"], ["sampleSize", "Items tested", "number"], ["testResult", "Result", "select", ["", ...TEST_RESULTS]],
      ["testEvidenceRef", "Evidence"], ["testedBy", "Tested by"],
    ],
    itemsTested: [["ref", "Item"], ["date", "Date", "date"], ["result", "Result", "text", "Worked, or what went wrong"], ["note", "Note"]],
    controlDeficiencies: [
      ["title", "Weakness"], ["section", "Section"], ["description", "What was found", "area"], ["effect", "What it could lead to", "area"],
      ["recommendation", "Recommendation", "area"], ["evidenceRef", "Evidence"], ["significance", "How much it matters", "select", SIGNIFICANCE], ["decidedBy", "Decided by"],
      ["managementResponse", "Management's reply", "area"], ["responseOwner", "Who will act"], ["responseDate", "By when", "date"],
    ],
    otherInformation: [
      ["documents", "Documents", "text", "e.g. directors' report, chair's statement"], ["result", "Result of reading them", "select", ["", ...OTHER_INFORMATION_RESULTS]],
      ["details", "What was found and how it was settled", "area"], ["readBy", "Read by"], ["readDate", "Date read", "date"], ["evidenceRef", "Evidence"],
    ],
    representationMatters: [["text", "Statement management should confirm", "area", "Written as management would say it: We confirm that..."]],
    irregularityConclusion: [
      ["conclusion", "The auditor's conclusion", "select", ["", ...RI_CONCLUSIONS]], ["by", "Considered by"], ["date", "Date", "date"],
      ["basis", "Reasons", "area", "What was considered, including fraud, breaches of law, losses and directors' duties"],
    ],
    irregularity: [
      ["title", "Matter"], ["description", "What happened", "area", "The unlawful act or omission, with dates and amounts"], ["person", "Who was responsible, and their part in managing the entity"],
      ["limbs", "Part of the definition that may apply", "checks", RI_LIMBS], ["basis", "Reasons for the decision", "area"], ["evidenceRef", "Evidence"],
      ["decision", "Decision", "select", RI_DECISIONS], ["decidedBy", "Decided by"], ["decidedAt", "Date decided", "date"],
    ],
    irregularityReports: [
      ["firstReportDate", "First report sent", "date"], ["noticeDate", "Notice to the board sent", "date"], ["discussionDate", "Discussed with the board", "date"],
      ["representations", "What the board said", "area"], ["secondReportDate", "Second report sent", "date"],
      ["outcome", "Outcome for the second report", "select", { "": "Undecided", ...RI_OUTCOMES }], ["outcomeBasis", "Reasons for that outcome", "area"],
    ],
  };

  const LETTERS = [
    { kind: "engagement-letter", label: "Engagement letter" },
    { kind: "representation-letter", label: "Representation letter" },
    { kind: "governance-letter", label: "Letter to those in charge" },
    { kind: "management-letter", label: "Management letter" },
    { kind: "audit-report", label: "Audit report" },
    { kind: "ri-first-report", label: "First report", perMatter: true },
    { kind: "ri-notice", label: "Notice to the board", perMatter: true },
    { kind: "ri-second-report", label: "Second report", perMatter: true },
  ];

  // What only an auditor may decide. Agents can prepare everything around these but not set or change them.
  const DECISIONS = {
    planning: { lists: { serviceOrganisations: ["conclusion"], walkthroughs: ["testResult"] }, records: {}, values: ["revisedStandardsAdoptedEarly"] },
    completion: {
      lists: { controlDeficiencies: ["significance", "decidedBy"] },
      records: { otherInformation: ["result", "readBy", "readDate"], reportableIrregularities: ["conclusion", "by", "date", "basis"] },
      values: [],
    },
  };
  const MATTER_DECISIONS = ["decision", "decidedBy", "decidedAt", "outcome", "firstReportDate", "noticeDate", "secondReportDate"];

  const asList = (value) => (Array.isArray(value) ? value.filter((row) => row && typeof row === "object") : []);
  const asRecord = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});
  const said = (value) => (value === true ? "yes" : value === false || value === null || value === undefined ? "" : String(value).trim());
  const neutral = new Set(["", "Undecided", "Under consideration", "Not yet read"]);

  function changedIn(before, after, fields, label) {
    return fields.filter((key) => said(before[key]) !== said(after[key]) && !(neutral.has(said(before[key])) && neutral.has(said(after[key]))))
      .map((key) => `${label}.${key}`);
  }

  function changedRows(before, after, fields, label) {
    const known = new Map(asList(before).map((row, index) => [said(row.id) || `#${index}`, row]));
    const found = asList(after).flatMap((row, index) => {
      const key = said(row.id) || `#${index}`;
      const old = known.get(key) || {};
      known.delete(key);
      return changedIn(old, row, fields, `${label}[${key}]`);
    });
    // Removing a record would remove the decision on it.
    for (const [key, row] of known) if (fields.some((field) => !neutral.has(said(row[field])))) found.push(`${label}[${key}]`);
    return found;
  }

  /** The auditor's decisions that differ between two versions of planning or completion. */
  function changedDecisions(kind, before, after) {
    const rules = DECISIONS[kind];
    if (!rules) return [];
    const old = asRecord(before);
    const now = asRecord(after);
    const found = changedIn(old, now, rules.values, kind);
    for (const [key, fields] of Object.entries(rules.lists)) found.push(...changedRows(old[key], now[key], fields, key));
    for (const [key, fields] of Object.entries(rules.records)) found.push(...changedIn(asRecord(old[key]), asRecord(now[key]), fields, key));
    if (kind === "completion") {
      found.push(...changedRows(asRecord(old.reportableIrregularities).items, asRecord(now.reportableIrregularities).items, MATTER_DECISIONS, "reportableIrregularities.items"));
    }
    return found;
  }

  function isSouthAfrica(eng) {
    const raw = eng && eng.jurisdictionProfile;
    const text = said(raw && typeof raw === "object" ? raw.id || raw.code || raw.label : raw).toLowerCase();
    return ["za", "zaf", "rsa"].includes(text) || text.startsWith("south africa");
  }

  function daysAfter(day, count) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(said(day));
    if (!match) return "";
    return new Date(Date.UTC(+match[1], +match[2] - 1, +match[3] + count)).toISOString().slice(0, 10);
  }

  // ---------------------------------------------------------------- forms

  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function field(path, [key, label, kind = "text", extra], record) {
    const at = `${path}${path ? "." : ""}${key}`;
    const id = `rec-${at.replace(/[^A-Za-z0-9]+/g, "-")}`;
    const value = record[key];
    if (kind === "flag") {
      return `<label class="toggle-row"><span>${esc(label)}</span><input type="checkbox" id="${id}" data-rec="${esc(at)}" ${value === true ? "checked" : ""} /></label>`;
    }
    if (kind === "checks") {
      const chosen = Array.isArray(value) ? value : [];
      return `<fieldset class="field"><legend>${esc(label)}</legend>${Object.entries(extra).map(([option, text]) =>
        `<label class="toggle-row"><span>${esc(text)}</span><input type="checkbox" data-rec-check="${esc(at)}" value="${esc(option)}" ${chosen.includes(option) ? "checked" : ""} /></label>`).join("")}</fieldset>`;
    }
    let control;
    if (kind === "select") {
      const options = Array.isArray(extra) ? extra.map((text) => [text, text || "Not recorded"]) : Object.entries(extra);
      control = `<select class="select-input" id="${id}" data-rec="${esc(at)}">${options.map(([option, text]) =>
        `<option value="${esc(option)}" ${said(value) === option ? "selected" : ""}>${esc(text)}</option>`).join("")}</select>`;
    } else if (kind === "area") {
      control = `<textarea class="textarea" rows="2" id="${id}" data-rec="${esc(at)}" placeholder="${esc(extra || "")}">${esc(value)}</textarea>`;
    } else {
      control = `<input class="input" id="${id}" data-rec="${esc(at)}" type="${kind === "date" ? "date" : "text"}" ${kind === "number" ? 'inputmode="numeric"' : ""} value="${esc(value)}" placeholder="${esc(extra || "")}" />`;
    }
    return `<div class="field"><label for="${id}">${esc(label)}</label>${control}</div>`;
  }

  const form = (name, path, record) => `<div class="inline-form-grid">${FIELDS[name].map((item) => field(path, item, asRecord(record))).join("")}</div>`;

  function card(id, title, sub, body, action = "") {
    return `<div class="card" id="${id}"><div class="card-header"><div><h2 class="card-title">${esc(title)}</h2><div class="card-sub">${esc(sub)}</div></div>${action}</div>${body}</div>`;
  }

  const addButton = (path, label) => `<button type="button" class="btn btn-sm" data-rec-add="${esc(path)}">+ ${esc(label)}</button>`;

  function rows(name, path, list, empty, title, after = () => "") {
    const items = Array.isArray(list) ? list : [];
    if (!items.length) return `<div class="empty-state"><p>${esc(empty)}</p></div>`;
    return items.map((row, index) => `<div class="record-box">
      <div class="card-header"><strong>${esc(title(asRecord(row), index))}</strong><button type="button" class="btn btn-sm" data-rec-del="${esc(path)}.${index}">Remove</button></div>
      ${form(name, `${path}.${index}`, row)}${after(asRecord(row), `${path}.${index}`)}</div>`).join("");
  }

  const letterButton = (letter, item = "") => `<button type="button" class="btn btn-sm" data-letter="${letter.kind}" data-letter-item="${esc(item)}">${esc(letter.label)}</button>`;

  function planningCards(eng, planning) {
    const walkthroughs = Array.isArray(planning.walkthroughs) ? planning.walkthroughs : [];
    const relied = walkthroughs.map((row, index) => [asRecord(row), index]).filter(([row]) => row.relianceDecision === "Reliance");
    const tests = relied.length
      ? relied.map(([row, index]) => `<div class="record-box"><strong>${esc([row.section, row.controlObjective].filter(Boolean).join(" · ") || "Control")}</strong>
          ${form("controlTest", `walkthroughs.${index}`, row)}
          <div class="card-header" style="margin-top:8px"><span class="card-sub">Items tested</span>${addButton(`walkthroughs.${index}.itemsTested`, "Add item")}</div>
          ${asList(row.itemsTested).length ? rows("itemsTested", `walkthroughs.${index}.itemsTested`, row.itemsTested, "", (item, n) => said(item.ref) || `Item ${n + 1}`) : ""}</div>`).join("")
      : '<div class="empty-state"><p>No control is relied on. Choose Reliance on a walkthrough to record a test of that control.</p></div>';
    return card("controlTestsCard", "Tests of controls", "Relying on a control needs evidence that it worked through the period", tests)
      + card("serviceOrganisationsCard", "Service organisations", "Outside providers that process or keep the entity's records, such as a payroll bureau",
        rows("serviceOrganisations", "serviceOrganisations", planning.serviceOrganisations, "No service organisation is recorded.", (row, n) => said(row.name) || `Provider ${n + 1}`), addButton("serviceOrganisations", "Add provider"))
      + card("letterDetailsCard", "Period and letter details", "Used in the engagement letter and the other drafts. Anything left blank is marked in the draft for you to fill in",
        `<div class="inline-form-grid">${field("", ["periodStart", "First day of the period, if not twelve months", "date"], planning)}${field("", ["revisedStandardsAdoptedEarly", "ISA 240 (Revised) and ISA 570 (Revised 2024) adopted early", "flag"], planning)}</div>
        ${form("letterDetails", "letterDetails", planning.letterDetails)}`);
  }

  function matterSteps(row, path) {
    if (row.decision !== "Reportable") return "";
    const due = (days) => daysAfter(row.firstReportDate, days) || "set by the date of the first report";
    return `<div class="banner banner-warn" style="margin:10px 0"><div><strong>Section 45 dates</strong><div>First report to the IRBA: without delay. Written notice to the management board: by ${esc(due(3))}. Second report: by ${esc(due(30))}.</div></div></div>
      ${form("irregularityReports", path, row)}
      <div class="pill-row" style="margin-top:8px">${LETTERS.filter((letter) => letter.perMatter).map((letter) => letterButton({ ...letter, label: `Draft: ${letter.label}` }, row.id)).join("")}</div>`;
  }

  function completionCards(eng, completion) {
    const record = asRecord(completion.reportableIrregularities);
    const cards = [
      card("controlDeficienciesCard", "Control weaknesses", "What was found, what to recommend, and how much it matters. Significant ones go to those charged with governance in writing",
        rows("controlDeficiencies", "controlDeficiencies", completion.controlDeficiencies, "No control weakness is recorded.", (row, n) => said(row.title) || `Weakness ${n + 1}`), addButton("controlDeficiencies", "Add weakness")),
    ];
    if (isSouthAfrica(eng)) {
      cards.push(card("irregularitiesCard", "Reportable irregularities", "Auditing Profession Act 26 of 2005, section 45. The auditor decides. The app keeps the record and works out the dates",
        `${form("irregularityConclusion", "reportableIrregularities", record)}<div style="margin-top:12px">${rows("irregularity", "reportableIrregularities.items", record.items, "No matter is recorded.",
          (row, n) => said(row.title) || `Matter ${n + 1}`, matterSteps)}</div>`, addButton("reportableIrregularities.items", "Add matter")));
    }
    cards.push(
      card("otherInformationCard", "Other information in the annual report", "Read it, and compare it with the financial statements and with what the audit found", form("otherInformation", "otherInformation", completion.otherInformation)),
      card("representationMattersCard", "Extra written representations", "Added to the representation letter word for word",
        rows("representationMatters", "representationMatters", completion.representationMatters, "The letter holds the standard representations only.", (row, n) => `Statement ${n + 1}`), addButton("representationMatters", "Add statement")),
      card("lettersCard", "Letters and reports", "Editable Word drafts made from this file. Each one stays a draft until a person has read, completed and signed it",
        `<div class="pill-row">${LETTERS.filter((letter) => !letter.perMatter).map((letter) => letterButton(letter)).join("")}</div>
         <div class="pill-row" style="margin-top:10px"><button type="button" class="btn btn-sm btn-soft" data-file-papers>Planning and completion papers (Excel)</button></div>`));
    return cards.join("");
  }

  // ---------------------------------------------------------------- saving what is typed

  const SAFE_KEY = /^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9]+$/;

  /** The holder of a path and its last key, making records and lists on the way when asked. */
  function locate(target, path, make) {
    const keys = path.split(".");
    if (!keys.every((key) => SAFE_KEY.test(key))) return null;
    let holder = target;
    for (let i = 0; i < keys.length - 1; i += 1) {
      if (!holder[keys[i]] || typeof holder[keys[i]] !== "object") {
        if (!make) return null;
        holder[keys[i]] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      }
      holder = holder[keys[i]];
    }
    return [holder, keys[keys.length - 1]];
  }

  /** Connects the forms to the record they edit. Nothing is saved until the tab's own Save button is pressed. */
  function bind(container, target, { redraw, newId, draft, filePapers }) {
    const redrawOn = /\.(decision|firstReportDate)$/;
    container.querySelectorAll("[data-rec]").forEach((el) => {
      const path = el.dataset.rec;
      const store = () => { const [holder, key] = locate(target, path, true); holder[key] = el.type === "checkbox" ? el.checked : el.value; };
      el.addEventListener("input", store);
      el.addEventListener("change", () => { store(); if (redrawOn.test(path)) redraw(); });
    });
    container.querySelectorAll("[data-rec-check]").forEach((el) => el.addEventListener("change", () => {
      const [holder, key] = locate(target, el.dataset.recCheck, true);
      const chosen = new Set(Array.isArray(holder[key]) ? holder[key] : []);
      if (el.checked) chosen.add(el.value); else chosen.delete(el.value);
      holder[key] = [...chosen];
    }));
    container.querySelectorAll("[data-rec-add]").forEach((el) => el.addEventListener("click", () => {
      const [holder, key] = locate(target, el.dataset.recAdd, true);
      if (!Array.isArray(holder[key])) holder[key] = [];
      const fresh = { id: newId("REC") };
      if (key === "controlDeficiencies") fresh.significance = "Undecided";
      if (el.dataset.recAdd === "reportableIrregularities.items") fresh.decision = "Under consideration";
      holder[key].push(fresh);
      redraw();
    }));
    container.querySelectorAll("[data-rec-del]").forEach((el) => el.addEventListener("click", () => {
      const found = locate(target, el.dataset.recDel, false);
      if (found && Array.isArray(found[0])) found[0].splice(Number(found[1]), 1);
      redraw();
    }));
    container.querySelectorAll("[data-letter]").forEach((el) => el.addEventListener("click", () => draft(el.dataset.letter, el.dataset.letterItem)));
    container.querySelectorAll("[data-file-papers]").forEach((el) => el.addEventListener("click", filePapers));
  }

  root.EAF_FILE_RECORDS = {
    FIELDS, LETTERS, DECISIONS, SIGNIFICANCE, REPORT_TYPES, OTHER_INFORMATION_RESULTS, TEST_RESULTS, RI_CONCLUSIONS, RI_DECISIONS, RI_LIMBS, RI_OUTCOMES,
    changedDecisions, isSouthAfrica, daysAfter, planningCards, completionCards, bind,
  };
})(typeof window !== "undefined" ? window : globalThis);
