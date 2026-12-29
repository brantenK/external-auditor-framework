// External Auditor Framework — Zero-dependency Node ESM bridge for dual-scheme audit catalog,
// section/schedule schemas, WP templates, and area calculators.
// Loads the classic-script UMD modules in an isolated node:vm context so they
// work identically under browser <script> tags, CJS require(), and Node ESM packages.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const BRIDGE_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(BRIDGE_DIR, "..");

function loadCatalogBundle() {
  const sandbox = {
    console,
    Math,
    Date,
    Number,
    String,
    Array,
    Object,
    Set,
    Map,
    RegExp,
    JSON,
    Error,
    TypeError,
    isFinite,
    isNaN,
    parseInt,
    parseFloat,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const runFile = (relPath) => {
    const fullPath = path.join(ROOT_DIR, relPath);
    const code = fs.readFileSync(fullPath, "utf8");
    vm.runInContext(code, ctx, { filename: fullPath });
  };

  runFile("catalog.js");
  runFile("catalog-sections.js");
  runFile("wp-templates.js");
  runFile("area-calculators.js");
  runFile("file-records.js");

  return {
    catalog: sandbox.EAF_CATALOG,
    sectionLib: sandbox.EAF_SECTION_LIBRARY,
    wpTemplates: sandbox.EAF_WP_TEMPLATES,
    areaCalculators: sandbox.EAF_AREA_CALCULATORS,
    fileRecords: sandbox.EAF_FILE_RECORDS,
  };
}

const { catalog, sectionLib, wpTemplates, areaCalculators, fileRecords } = loadCatalogBundle();

function norm(v) {
  return String(v == null ? "" : v).trim().toLowerCase();
}

function normScheme(scheme) {
  const s = norm(scheme);
  return s === "caseware" || s === "cw" ? "caseware" : "international";
}

function activeRefFor(item, scheme) {
  const sc = normScheme(scheme);
  if (!item) return "";
  return sc === "caseware"
    ? (item.casewareRef || item.ref || item.areaId || item.id || "")
    : (item.internationalRef || item.casewareRef || item.ref || item.areaId || item.id || "");
}

// Lookup index for canonical areas (A01–A27), primary lead sheets (700/720/750), and schedules (131 + 27 lead WPs)
const LEAD_ENTRIES = Object.entries(catalog.LEAD_SHEETS || {})
  .filter(([key]) => !/^A\d{2}$/.test(key) && ["700", "720", "750"].includes(key))
  .map(([key, ls]) => ({
    key,
    casewareRef: ls.casewareRef || key,
    internationalRef: ls.internationalRef || "",
    name: ls.name || "",
    isaRefs: Array.isArray(ls.isaRefs) ? ls.isaRefs.slice() : [],
    accountingRefs: Array.isArray(ls.accountingRefs) ? ls.accountingRefs.slice() : [],
    workingPapers: Array.isArray(ls.workingPapers) ? ls.workingPapers.slice() : [],
  }));

function findCanonicalArea(refOrId) {
  const q = norm(refOrId);
  if (!q) return null;
  return (sectionLib.AREAS || []).find((a) =>
    norm(a.areaId) === q
    || norm(a.areaKey) === q
    || norm(a.casewareRef) === q
    || norm(a.internationalRef) === q
    || norm(a.leadRef) === q
    || norm(a.title) === q
  ) || null;
}

function findLeadSheet(refOrId) {
  const q = norm(refOrId);
  if (!q) return null;
  return LEAD_ENTRIES.find((ls) =>
    norm(ls.key) === q
    || norm(ls.casewareRef) === q
    || norm(ls.internationalRef) === q
    || norm(ls.name) === q
  ) || null;
}

function findSchedule(refOrPlanKey) {
  const q = norm(refOrPlanKey);
  if (!q) return null;
  for (const area of sectionLib.AREAS || []) {
    for (const sched of area.schedules || []) {
      if (
        norm(sched.planKey) === q
        || norm(sched.ref) === q
        || norm(sched.casewareRef) === q
        || norm(sched.internationalRef) === q
      ) {
        return { area, sched };
      }
    }
  }
  return null;
}

function findLeadWorkingPaper(refOrKey) {
  const q = norm(refOrKey);
  if (!q) return null;
  for (const ls of LEAD_ENTRIES) {
    for (const wp of ls.workingPapers) {
      if (
        norm(wp.ref) === q
        || norm(wp.internationalRef) === q
        || norm(`${ls.key}.${wp.key}`) === q
      ) {
        return { ls, wp };
      }
    }
  }
  return null;
}

export function resolveRef(areaIdOrRef, scheme = "international") {
  const sc = normScheme(scheme);
  const q = String(areaIdOrRef == null ? "" : areaIdOrRef).trim();
  if (!q) return null;

  // 1. Canonical area (A01–A27)
  const area = findCanonicalArea(q);
  if (area) {
    return {
      kind: "area",
      id: area.areaId,
      areaId: area.areaId,
      casewareRef: area.casewareRef,
      internationalRef: area.internationalRef,
      activeRef: activeRefFor(area, sc),
      scheme: sc,
      title: area.title,
      isaRefs: area.isaRefs.slice(),
      accountingRefs: area.accountingRefs.slice(),
    };
  }

  // 2. Primary P&L lead sheet (700/720/750)
  const ls = findLeadSheet(q);
  if (ls) {
    return {
      kind: "lead",
      id: ls.key,
      areaId: ls.key,
      casewareRef: ls.casewareRef,
      internationalRef: ls.internationalRef,
      activeRef: activeRefFor(ls, sc),
      scheme: sc,
      title: ls.name,
      isaRefs: ls.isaRefs.slice(),
      accountingRefs: ls.accountingRefs.slice(),
    };
  }

  // 3. Canonical schedule (A01.01–A27.03 / OB.10–IA.30 / CC-01.1–BS-11.3)
  const schedHit = findSchedule(q);
  if (schedHit) {
    const { area: parentArea, sched } = schedHit;
    return {
      kind: "schedule",
      id: sched.planKey,
      areaId: parentArea.areaId,
      planKey: sched.planKey,
      casewareRef: sched.casewareRef || sched.ref,
      internationalRef: sched.internationalRef,
      activeRef: activeRefFor(sched, sc),
      scheme: sc,
      title: sched.title,
      isaRefs: sched.isaRefs.slice(),
      accountingRefs: sched.accountingRefs.slice(),
    };
  }

  // 4. Primary lead-sheet working paper (700.10–750.90 / IS-10.1–IS-70.9)
  const wpHit = findLeadWorkingPaper(q);
  if (wpHit) {
    const { ls: parentLs, wp } = wpHit;
    return {
      kind: "working_paper",
      id: wp.ref,
      areaId: parentLs.key,
      casewareRef: wp.ref,
      internationalRef: wp.internationalRef || "",
      activeRef: sc === "caseware" ? wp.ref : (wp.internationalRef || wp.ref),
      scheme: sc,
      title: wp.name,
      isaRefs: parentLs.isaRefs.slice(),
      accountingRefs: parentLs.accountingRefs.slice(),
    };
  }

  return null;
}

export function resolveWpRef(ref, areaOrCode, scheme = "international") {
  const area = areaOrCode && typeof areaOrCode === "object"
    ? areaOrCode
    : (findCanonicalArea(areaOrCode) || findLeadSheet(areaOrCode) || findSchedule(areaOrCode)?.area || null);
  return wpTemplates.resolveWpRef(ref, area, scheme, sectionLib);
}

export function listAuditAreas({ scheme = "international", includeDormant = true } = {}) {
  const sc = normScheme(scheme);
  return (sectionLib.AREAS || [])
    .filter((a) => includeDormant || !a.dormantByDefault)
    .map((a) => ({
      areaId: a.areaId,
      areaKey: a.areaKey,
      stage: a.stage,
      task: a.task,
      title: a.title,
      mode: a.mode,
      leadRef: a.leadRef,
      linkedTo: a.linkedTo,
      casewareRef: a.casewareRef,
      internationalRef: a.internationalRef,
      activeRef: activeRefFor(a, sc),
      scheme: sc,
      isaRefs: Array.isArray(a.isaRefs) ? a.isaRefs.slice() : [],
      accountingRefs: Array.isArray(a.accountingRefs) ? a.accountingRefs.slice() : [],
      dormantByDefault: Boolean(a.dormantByDefault),
      scheduleCount: a.schedules.length,
      schedules: a.schedules.map((s) => ({
        planKey: s.planKey,
        ref: s.ref,
        casewareRef: s.casewareRef || s.ref,
        internationalRef: s.internationalRef,
        activeRef: activeRefFor(s, sc),
        title: s.title,
        paperType: s.paperType,
      })),
    }));
}

export function getAreaDetail(areaIdOrRef, { scheme = "international" } = {}) {
  const sc = normScheme(scheme);
  const area = findCanonicalArea(areaIdOrRef) || findSchedule(areaIdOrRef)?.area;
  if (area) {
    return {
      kind: "area",
      areaId: area.areaId,
      areaKey: area.areaKey,
      stage: area.stage,
      task: area.task,
      title: area.title,
      mode: area.mode,
      leadRef: area.leadRef,
      linkedTo: area.linkedTo,
      casewareRef: area.casewareRef,
      internationalRef: area.internationalRef,
      activeRef: activeRefFor(area, sc),
      scheme: sc,
      isaRefs: area.isaRefs.slice(),
      accountingRefs: area.accountingRefs.slice(),
      dormantByDefault: Boolean(area.dormantByDefault),
      scheduleCount: area.schedules.length,
      schedules: area.schedules.map((s) => ({
        ...s,
        casewareRef: s.casewareRef || s.ref,
        activeRef: activeRefFor(s, sc),
        isaRefs: s.isaRefs.slice(),
        accountingRefs: s.accountingRefs.slice(),
        requiredDocuments: s.requiredDocuments.slice(),
        fields: s.fields.slice(),
        formulaRules: s.formulaRules.slice(),
      })),
    };
  }

  const ls = findLeadSheet(areaIdOrRef);
  if (ls) {
    return {
      kind: "lead",
      areaId: ls.key,
      title: ls.name,
      casewareRef: ls.casewareRef,
      internationalRef: ls.internationalRef,
      activeRef: activeRefFor(ls, sc),
      scheme: sc,
      isaRefs: ls.isaRefs.slice(),
      accountingRefs: ls.accountingRefs.slice(),
      dormantByDefault: false,
      scheduleCount: ls.workingPapers.length,
      workingPapers: ls.workingPapers.map((wp) => ({
        ...wp,
        casewareRef: wp.ref,
        activeRef: sc === "caseware" ? wp.ref : (wp.internationalRef || wp.ref),
      })),
    };
  }

  return null;
}

export function getScheduleSchema(planKeyOrRef, { scheme = "international" } = {}) {
  const sc = normScheme(scheme);
  const hit = findSchedule(planKeyOrRef);
  if (!hit) return null;
  const { area, sched } = hit;
  const calcSchema = areaCalculators.getScheduleSchema(area.areaId, sched.ref);
  return {
    areaId: area.areaId,
    areaKey: area.areaKey,
    areaTitle: area.title,
    areaMode: area.mode,
    areaCasewareRef: area.casewareRef,
    areaInternationalRef: area.internationalRef,
    leadRef: area.leadRef,
    linkedTo: area.linkedTo,
    dormantByDefault: Boolean(area.dormantByDefault),
    planKey: sched.planKey,
    ref: sched.ref,
    casewareRef: sched.casewareRef || sched.ref,
    internationalRef: sched.internationalRef,
    activeRef: activeRefFor(sched, sc),
    scheme: sc,
    isaRefs: sched.isaRefs.slice(),
    accountingRefs: sched.accountingRefs.slice(),
    title: sched.title,
    stage: sched.stage,
    task: sched.task,
    paperType: sched.paperType,
    intendedUsers: sched.intendedUsers.slice(),
    requiredDocuments: sched.requiredDocuments.slice(),
    prompt: sched.prompt,
    fields: sched.fields.slice(),
    fieldKeys: calcSchema && Array.isArray(calcSchema.fieldKeys) ? calcSchema.fieldKeys.slice() : undefined,
    formulaRules: sched.formulaRules.slice(),
    negativeTestRule: sched.negativeTestRule,
    defaultRows: areaCalculators.getDefaultRows(area.areaId, sched.ref),
  };
}

export function evaluateAreaSchedule(planKeyOrRef, payloadOrSchedRef, contextOrPayload, maybeContext) {
  let targetKey = planKeyOrRef;
  let payload = payloadOrSchedRef;
  let context = contextOrPayload;

  // Support legacy 4-arg invocation: (areaId, schedRef, payload, context)
  if (typeof payloadOrSchedRef === "string" && payloadOrSchedRef.trim() !== "") {
    targetKey = payloadOrSchedRef;
    payload = contextOrPayload;
    context = maybeContext;
  }

  const resolved = resolveRef(targetKey, context?.referenceScheme || "international");
  const evalPayload = payload && typeof payload === "object" ? payload : {};
  // The calculators read the year-end and currency from the engagement itself, as the screens pass it.
  const given = context && typeof context === "object" ? context : {};
  const evalContext = given.engagement && typeof given.engagement === "object" ? { ...given.engagement, ...given } : given;

  let result;
  if (resolved && resolved.kind === "schedule") {
    result = areaCalculators.evaluateAreaSchedule(resolved.areaId, resolved.casewareRef, evalPayload, evalContext);
  } else if (typeof payloadOrSchedRef === "string") {
    result = areaCalculators.evaluateAreaSchedule(planKeyOrRef, payloadOrSchedRef, evalPayload, evalContext);
  } else {
    result = areaCalculators.evaluateAreaSchedule(targetKey, evalPayload, evalContext);
  }

  return {
    ...result,
    blockers: Array.isArray(result.blockers) ? result.blockers : [],
    warnings: Array.isArray(result.warnings) ? result.warnings : [],
    alerts: Array.isArray(result.alerts) ? result.alerts : [],
    variances: Array.isArray(result.variances) ? result.variances : [],
    rows: Array.isArray(result.rows) ? result.rows : [],
    casewareRef: resolved?.casewareRef || result.scheduleRef || "",
    internationalRef: resolved?.internationalRef || "",
    isaRefs: resolved?.isaRefs || [],
    accountingRefs: resolved?.accountingRefs || [],
  };
}

const hasContent = (value) => (value && typeof value === "object"
  ? Object.values(value).some(hasContent)
  : value !== null && value !== undefined && String(value).trim() !== "");

/** The saved copy the exporter prints: the lead sheet's, unless the section's was saved later. */
function savedSchedules(section) {
  const chosen = {};
  for (const holder of [section?.leadSheet, section]) {
    for (const [ref, schedule] of Object.entries(holder?.schedules || {})) {
      if (!schedule || typeof schedule !== "object") continue;
      const current = chosen[ref];
      if (!current || String(schedule.updatedAt || "") > String(current.updatedAt || "")) chosen[ref] = schedule;
    }
  }
  return chosen;
}

function allAssertionLabels() {
  const labels = {};
  for (const list of Object.values(catalog.ASSERTIONS_BY_TYPE || {})) {
    for (const item of list) if (!labels[item.id]) labels[item.id] = item.label;
  }
  return labels;
}

/** The wording of the tick lists, for the workbook of planning and completion papers. */
export function buildFileContext() {
  return JSON.parse(JSON.stringify({
    assertionLabels: allAssertionLabels(), acceptance: catalog.ACCEPTANCE_ITEMS, threats: catalog.INDEPENDENCE_THREATS,
    goingConcern: catalog.GOING_CONCERN_INDICATORS, representations: catalog.REPRESENTATION_ITEMS, statementChecks: catalog.AFS_CHECKLIST,
  }));
}

/** The auditor's decisions that differ between two versions of planning or completion. */
export const changedDecisions = (kind, before, after) => fileRecords.changedDecisions(kind, before, after);

export { fileRecords };

export const LETTER_KINDS = fileRecords.LETTERS.map((letter) => letter.kind);

/**
 * What the working-paper exporter needs from the catalogue for one section: titles and references for
 * its schedules, what each one asks for, and the calculator result worked out from the figures on file now.
 */
/** `live` adds the schedules nobody has started, which only the screen shows. */
export function buildExportContext(engagement, sectionCode, live = false) {
  const eng = engagement && typeof engagement === "object" ? engagement : {};
  const wanted = norm(sectionCode);
  const sections = Array.isArray(eng.sections) ? eng.sections : [];
  const section = sections.find((s) => norm(s?.code) === wanted)
    || sections.find((s) => [s?.areaId, s?.casewareRef, s?.internationalRef].some((v) => v && norm(v) === wanted))
    || null;
  const area = findCanonicalArea(section?.areaId) || findCanonicalArea(section?.code || sectionCode);
  const lead = findLeadSheet(section?.code || sectionCode);
  const source = lead || area;

  const schedules = {};
  const planned = live && area && !lead ? Object.fromEntries((area.schedules || []).map((s) => [s.ref, {}])) : {};
  for (const [key, schedule] of Object.entries({ ...planned, ...savedSchedules(section) })) {
    const schema = getScheduleSchema(key) || getScheduleSchema(schedule.planKey) || getScheduleSchema(schedule.ref);
    if (!schema) continue;
    let result = null;
    if (hasContent(schedule.rows) || hasContent(schedule.fields) || hasContent(schedule.testingRows) || schedule.calculatorResult) {
      try {
        const fresh = evaluateAreaSchedule(schema.ref, schedule, {
          engagement: eng, materiality: eng.materiality, currencySymbol: eng.currencySymbol || "$",
        });
        const { status, blockers, warnings, alerts, variances, metrics } = fresh;
        result = { status, blockers, warnings, alerts, variances, metrics };
      } catch (err) {
        result = { status: "Not calculated", blockers: [String((err && err.message) || err)] };
      }
    }
    schedules[key] = {
      ref: schema.casewareRef, internationalRef: schema.internationalRef, title: schema.title, prompt: schema.prompt,
      isaRefs: catalog.standardsForEngagement(schema.isaRefs, eng), requiredDocuments: schema.requiredDocuments, fields: schema.fields, result,
    };
  }

  const assertionLabels = allAssertionLabels();
  const vouching = catalog.SUBSTANTIVE_VOUCHING_SCHEDULE || {};
  const ownRate = eng.indirectTaxRate === null || eng.indirectTaxRate === undefined || eng.indirectTaxRate === ""
    ? NaN : Number(eng.indirectTaxRate);
  return JSON.parse(JSON.stringify({
    title: source?.title || source?.name || "",
    internationalRef: source?.internationalRef || "",
    isaRefs: catalog.standardsForEngagement(source?.isaRefs || [], eng),
    aliases: [section?.code, section?.areaId, ...[area, lead].filter(Boolean)
      .flatMap((item) => [item.areaId, item.key, item.casewareRef, item.internationalRef])].filter(Boolean),
    schedules,
    catalogueRefs: area && !lead ? (area.schedules || []).map((s) => s.casewareRef || s.ref) : [],
    workingPapers: lead ? lead.workingPapers : [],
    assertionLabels,
    taxRate: Number.isFinite(ownRate) ? ownRate / 100 : vouching.taxRate,
    verifiedTax: vouching.verifiedTax,
    salesTests: catalog.SALES_TESTS,
  }));
}

export function getReferenceSchemes() {
  return JSON.parse(JSON.stringify(catalog.REFERENCE_SCHEMES));
}

export function getJurisdictionPresets() {
  return JSON.parse(JSON.stringify(catalog.JURISDICTION_PRESETS));
}

export function getSeniorChecklistDefaults() {
  return catalog.createDefaultChecklist();
}

export { catalog, sectionLib, wpTemplates, areaCalculators };
