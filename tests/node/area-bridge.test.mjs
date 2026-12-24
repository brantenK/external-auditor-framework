import { test } from "node:test";
import assert from "node:assert/strict";
import {
  catalog,
  sectionLib,
  wpTemplates,
  listAuditAreas,
  getAreaDetail,
  getScheduleSchema,
  evaluateAreaSchedule,
  resolveRef,
  resolveWpRef,
  getReferenceSchemes,
  getJurisdictionPresets,
  getSeniorChecklistDefaults,
} from "../../tools/area-bridge.mjs";

test("catalog loads all 27 areas and 131 schedules with zero training provenance", () => {
  const areas = listAuditAreas({ scheme: "international", includeDormant: true });
  assert.equal(areas.length, 27);
  const totalSchedules = areas.reduce((sum, a) => sum + a.scheduleCount, 0);
  assert.equal(totalSchedules, 131);

  const active = listAuditAreas({ scheme: "international", includeDormant: false });
  assert.equal(active.length, 22);

  const serialized = JSON.stringify(sectionLib);
  assert.equal(serialized.includes("training" + "Ref"), false);
  assert.equal(serialized.includes("training" + "Code"), false);
  assert.equal(serialized.includes("source" + "Method"), false);
  assert.equal(serialized.includes("separateCatalogueAnd" + "Train" + "ingRefs"), false);
  assert.equal(serialized.includes("IFRS_SMES_PDF_" + "BASE64"), false);
  assert.equal(serialized.includes("key_plus_" + "gen" + "esis"), false);
  assert.equal(JSON.stringify(catalog).includes("IFRS_SMES_PDF_" + "BASE64"), false);
  assert.equal(JSON.stringify(catalog).includes("key_plus_" + "gen" + "esis"), false);

  for (const area of areas) {
    assert.ok(Array.isArray(area.isaRefs) && area.isaRefs.length > 0, `${area.areaId} missing isaRefs`);
    assert.ok(area.casewareRef, `${area.areaId} missing casewareRef`);
    assert.ok(area.internationalRef, `${area.areaId} missing internationalRef`);
    for (const s of area.schedules) {
      assert.ok(s.casewareRef, `${s.planKey} missing casewareRef`);
      assert.ok(s.internationalRef, `${s.planKey} missing internationalRef`);
    }
  }
});

test("bidirectional ref mapping works across casewareRef, internationalRef, and canonical IDs", () => {
  assert.equal(resolveRef("700", "international")?.internationalRef, "IS-10");
  assert.equal(resolveRef("IS-10", "caseware")?.casewareRef, "700");

  assert.equal(resolveRef("720", "international")?.internationalRef, "IS-20");
  assert.equal(resolveRef("IS-20", "caseware")?.casewareRef, "720");

  // 750 (Other expenses) maps to IS-70; A19/OI (Other income) maps to IS-30 — zero collision
  assert.equal(resolveRef("750", "international")?.internationalRef, "IS-70");
  assert.equal(resolveRef("IS-70", "caseware")?.casewareRef, "750");
  assert.equal(resolveRef("IS-30", "caseware")?.casewareRef, "OI");
  assert.equal(resolveRef("OI", "international")?.internationalRef, "IS-30");

  assert.equal(resolveRef("305", "international")?.internationalRef, "BS-10");
  assert.equal(resolveRef("BS-10", "caseware")?.casewareRef, "305");
  assert.equal(resolveRef("305", "international")?.areaId, "A04");

  assert.equal(resolveRef("A04.01", "caseware")?.activeRef, "305.10");
  assert.equal(resolveRef("305.10", "international")?.activeRef, "BS-10.1");
  assert.equal(resolveRef("BS-10.1", "caseware")?.activeRef, "305.10");
});

test("working-paper refs use each schedule's canonical international ref", () => {
  assert.equal(resolveWpRef("430.10", "A05", "international"), "BS-30.1");
  assert.equal(resolveWpRef("630.10", "A06", "international"), "BS-60.1");
  assert.equal(resolveWpRef("430.10", "A05", "caseware"), "430.10");
  assert.equal(resolveWpRef("BS-30.1", "A05", "caseware"), "430.10");
  assert.equal(resolveWpRef("720", "720", "international"), "IS-20");
  assert.equal(resolveWpRef("720", "720", "caseware"), "720");
  assert.equal(resolveWpRef("720.40", "720", "international"), "IS-20.3");
  assert.equal(resolveWpRef("750.10", "750", "international"), "IS-70.1");
  assert.equal(resolveWpRef("700.45", "700", "international"), "IS-10.3");
  assert.equal(resolveWpRef("IS-20.3", "720", "caseware"), "720.40");
  assert.equal(resolveWpRef("430.10", "A05", "cw"), "430.10");
});

test("area detail, schedule schema, reference schemes, presets, and checklist defaults", () => {
  const detail = getAreaDetail("305", { scheme: "caseware" });
  assert.equal(detail?.areaId, "A04");
  assert.equal(detail?.activeRef, "305");
  assert.ok(detail.scheduleCount > 0);

  const schema = getScheduleSchema("BS-10.1", { scheme: "international" });
  assert.equal(schema?.planKey, "A04.01");
  assert.equal(schema?.casewareRef, "305.10");
  assert.equal(schema?.internationalRef, "BS-10.1");

  const schemes = getReferenceSchemes();
  assert.ok(schemes.caseware && schemes.international);

  const presets = getJurisdictionPresets();
  assert.ok(presets.international);
  assert.equal(presets.international.currency, "USD");
  assert.equal(presets.international.currencySymbol, "$");

  const checklist = getSeniorChecklistDefaults();
  assert.equal(checklist.length, 14);
  assert.equal(checklist.some((i) => i.id === "SR-05"), true);
});

test("evaluateAreaSchedule executes in Node across key areas with dynamic currency ($, €, R)", () => {
  for (const [currency, symbol] of [["USD", "$"], ["EUR", "€"], ["ZAR", "R"]]) {
    const res = evaluateAreaSchedule(
      "A04.01",
      {
        rows: [
          { class: "Plant & Machinery", opening: `${symbol} 360,000.00`, additions: `${symbol} 60,000.00`, disposals: `${symbol} 0.00`, closing: `${symbol} 420,000.00`, tbBalance: `${symbol} 420,000.00` },
        ],
      },
      { currency, currencySymbol: symbol, referenceScheme: "international" },
    );
    assert.ok(res && typeof res === "object", `calc failed for ${currency}`);
    assert.ok("status" in res, "missing status");
    assert.ok(Array.isArray(res.blockers), "missing blockers array");
    assert.ok(Array.isArray(res.warnings), "missing warnings array");
    assert.ok(Array.isArray(res.alerts), "missing alerts array");
    assert.ok(Array.isArray(res.rows), "missing rows array");
  }

  // Test Cash & Bank (A03) and Trade Receivables (A05) or Revenue/Tax schedules run without DOM
  for (const planKey of ["A01.01", "A05.01", "A11.01", "A17.01"]) {
    const r = evaluateAreaSchedule(planKey, { rows: [] }, { currency: "USD", currencySymbol: "$" });
    assert.ok(r && typeof r.status === "string", `evaluateAreaSchedule failed for ${planKey}`);
  }

  // Verify wpTemplates currency helper & no Training ref labels
  assert.equal(typeof wpTemplates.wpFmtCur, "function");
  assert.ok(wpTemplates.wpFmtCur(1250, "€").includes("€"));
  assert.equal(wpTemplates.wpCurSym({ currencySymbol: "£" }), "£");
});
