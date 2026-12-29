// The whole of the revenue paper, filled in the way an auditor would and with a made-up client: the months, the margin,
// the number sequence, both samples, cut-off, the VAT returns, one correction, the signatures and the Excel file.
import fs from "node:fs";
import path from "node:path";

import { openBrowser, startApp } from "../harness.mjs";
import { debits } from "../expenses-work.mjs";
import { CONCLUSION, CREDITS_AFTER, CREDITS_BEFORE, DOCUMENTS, EXCEPTIONS, GL, INVOICES_AFTER, JOURNAL, MARGIN, PRIOR_MONTHS, PRIOR_TB, RECONCILING, RETURNS, RISK, SEQUENCE, SHEET_CONCLUSIONS, TB, USUAL_MARGIN, VOIDED, creditFor, cutoffBefore, procedures, saleFor } from "../revenue-work.mjs";
import { file, screens } from "../small-client.mjs";
import { wholeFile } from "../whole-file.mjs";

const LARGE = 16, SALES = 20, CREDITS = 5;

export default async function revenue() {
  const app = await startApp();
  const ui = await openBrowser("revenue");
  const { page, step, shot } = ui;
  const { nav, hub, text, toast, quiet, saved, role, start, bringIn, workbook } = screens(ui, app);
  const { left, plan, complete, checks, sign, recordChecks } = wholeFile(ui, app);
  const sheet = async (name) => {
    await nav("workpapers");
    await page.click('[data-wp-select="700"]');
    await page.click(`[data-wp-sheet="${name}"]`);
    await page.waitForSelector(`[data-wp-sheet="${name}"][aria-selected="true"]`);
  };
  const tall = async (name, height, width = 1366) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    await shot(name);
    await page.setViewportSize({ width: 1366, height: 768 });
  };
  const field = (key, value) => page.fill(`[data-wp-field="${key}"]`, String(value));
  const chosen = { invoice: [], credit: [] };
  const choose = async (kind, accounts, side, method, size) => {
    await nav("data");
    await page.click("#btnRunSample");
    await page.selectOption("#dataSampleSection", "700");
    await page.selectOption("#dataSampleKind", kind);
    await page.waitForSelector("[data-sample-account]");
    for (const box of await page.locator("[data-sample-account]").all()) await box.setChecked(accounts.includes(await box.inputValue()));
    await page.selectOption("#dataSampleSide", side);
    await page.selectOption("#dataSampleMethod", method);
    await page.fill("#dataSampleSize", String(size));
    await shot(`choose the sample ${kind}`);
    await quiet();
    await page.click("#dataSampleSubmit");
    await toast(/chosen for/);
    await saved();
  };
  const testItems = async (kind, seenFor) => {
    await sheet(`${kind}_testing`);
    const items = await page.$$eval("tr[data-wp-test-row]", (els) => els.map((el) => [el.dataset.wpTestRow, el.cells[3].textContent.trim()]));
    for (const [at, [id, reference]] of items.entries()) {
      const seen = seenFor(reference);
      chosen[kind].push(reference);
      const row = `tr[data-wp-test-row="${id}"]`;
      for (const [name, value] of Object.entries(seen.doc)) await page.fill(`${row} [data-wp-test-doc="${name}"]`, String(value));
      for (const [name, value] of Object.entries(seen.ticks)) await page.selectOption(`${row} [data-wp-test-tick="${name}"]`, value);
      await page.fill(`${row} [data-wp-test-field="notes"]`, seen.notes);
      if (at === 0) await shot(`filling in one ${kind}`);
      const found = EXCEPTIONS[seen.exception];
      if (found) {
        await page.click(`[data-wp-log-exception="${id}"]`);
        if (found.source) {
          await page.fill("#exAssert", found.assertion); await page.fill("#exSource", found.source); await page.fill("#exExp", found.expected); await page.fill("#exAct", found.actual);
        } else if (await page.inputValue("#exVar") !== String(Number(seen.exception))) throw new Error(`The difference offered is ${await page.inputValue("#exVar")}.`);
        await page.fill("#exVar", seen.exception);
        await shot(`an error found ${seen.exception}`);
        await page.click("#mSaveEx");
        await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
        if (!/^EXC-/.test(await page.inputValue(`${row} [data-wp-test-field="exceptionRef"]`))) throw new Error("The exception is not on its line.");
      }
      await page.selectOption(`${row} [data-wp-test-field="result"]`, found ? "Exception" : "Agreed");
      await saved();
    }
    console.log(`${kind} tested: ${chosen[kind].join(" ")}`);
    return items.length;
  };
  const cutoff = async (kind, count, before, after) => {
    await sheet(`${kind}_cutoff`);
    const at = (side, index, key) => `[data-wp-cutoff-kind="${kind}"][data-wp-cutoff-side="${side}"][data-wp-cutoff-idx="${index}"][data-wp-cutoff-field="${key}"]`;
    const set = async (side, index, key, value) => (key === "correctPeriod" ? page.selectOption(at(side, index, key), value) : page.fill(at(side, index, key), String(value)));
    await quiet();
    await page.click(`[data-wp-entry-bring="${kind}"]`); await toast(/listed/);
    await page.waitForSelector(at("before", count - 1, "docNo"));
    if (await page.locator(at("before", count, "docNo")).count()) throw new Error(`More than ${count} December entries are listed.`);
    for (let index = 0; index < count; index += 1) {
      for (const [key, value] of Object.entries(before(await page.inputValue(at("before", index, "docNo"))))) await set("before", index, key, value);
    }
    await saved();
    for (const [index, work] of after.entries()) {
      await page.click(`[data-wp-cutoff-add="after"][data-wp-cutoff-kind="${kind}"]`);
      await page.waitForSelector(at("after", index, "docNo"));
      for (const [key, value] of Object.entries(work)) await set("after", index, key, value);
      await saved();
    }
    await tall(`${kind} cut-off`, 1100, 1700);
  };
  try {
    await step("start the client", () => start("Umkomaas Tools (Pty) Ltd", "za", "2025-12-31"));
    await step("bring in the figures", () => bringIn(TB, GL));
    await step("bring in last year", async () => {
      await page.click('[data-import-kind="py"]');
      await page.setInputFiles("#impFile", file("Trial balance 2024.csv", PRIOR_TB));
      await page.waitForFunction(() => !document.getElementById("impSubmit").disabled);
      await quiet(); await page.click("#impSubmit"); await toast(/brought in/);
    });
    await step("fill the lead sheets", async () => { await page.click("#tbFillLeadSheets"); await saved(); await page.click("#tbPlacementsChecked"); await saved(); });
    await step("add the client's documents", async () => {
      await page.setInputFiles("#evidenceFileInput", DOCUMENTS.map((name) => ({ name: `${name}.pdf`, mimeType: "application/pdf",
        buffer: Buffer.from(`%PDF-1.4\n% ${name}, made up for this test\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n`) })));
      await toast(/documents added/);
    });
    await step("confirm materiality", async () => {
      await role("partner", "Thandi Partner");
      await nav("settings");
      await page.fill("#matOm", "68000"); await page.fill("#matPm", "51000"); await page.fill("#matCt", "3400");
      await page.click("#btnSaveEngagement"); await saved();
      await role("preparer", "Sipho Preparer");
    });
    await step("plan the audit", async () => {
      await plan("Client documents", 2025);
      await page.locator('[data-risk="0"][data-risk-field="description"]').fill(RISK.description);
      await page.locator('[data-risk="0"][data-risk-field="rating"]').selectOption("Significant");
      await page.locator('[data-risk="0"][data-risk-field="response"]').fill(RISK.response);
      await saved();
    });
    await step("sales by month", async () => {
      await sheet("sales_analysis");
      await quiet(); await page.click('[data-wp-months="sales_analysis"]'); await toast(/12 monthly totals are filled in/);
      for (const [month, work] of Object.entries(PRIOR_MONTHS)) { await field(`sa.${month}.py`, work.py); await field(`sa.${month}.note`, work.note); }
      await field("sa.journals.cy", -JOURNAL.amount);
      await saved();
      await tall("sales by month", 1100);
    });
    await step("margin by month", async () => {
      await sheet("gross_profit");
      await quiet(); await page.click('[data-wp-months="gross_profit"]'); await toast(/24 monthly totals are filled in/);
      for (const month of Object.keys(PRIOR_MONTHS)) await field(`gp.${month}.note`, MARGIN[month] || USUAL_MARGIN);
      await field("gp.journals.turnover", -JOURNAL.amount); await field("gp.journals.note", JOURNAL.margin);
      await saved();
      await tall("margin by month", 1100);
    });
    await step("number sequence", async () => {
      for (const [key, work] of Object.entries(SEQUENCE)) {
        await sheet(key);
        for (const [name, value] of Object.entries(work)) await field(`seq.${key}.${name}`, value);
        if (key === "invoice_sequence") {
          await page.click('[data-wp-seq-add="invoice"]');
          const at = (name) => `[data-wp-seq-field="${name}"][data-wp-seq-idx="0"]`;
          await page.waitForSelector(at("docNo"));
          await page.selectOption(at("condition"), VOIDED.condition);
          for (const name of ["docNo", "date", "details", "explanation"]) await page.fill(at(name), VOIDED[name]);
        }
        await saved();
      }
    });
    await step("choose the sales", () => choose("700.70", ["4000", "4010", "4020"], "credit", "monetary_unit", SALES - LARGE));
    await step("test each sale", async () => {
      const count = await testItems("invoice", saleFor);
      if (count !== SALES) throw new Error(`${count} sales are listed, not ${SALES}.`);
      const large = LARGE;
      for (const [name, value] of Object.entries({ first: "2201", last: "2239", count: "37, without the cancelled number and one sale of scrap", material: String(large), basis: String(37 - large), sample: String(SALES - large), nth: "Chosen by value, not every nth" })) await field(`tst.invoice_testing.${name}`, value);
      await saved();
      const heads = await page.$$eval(".wp750-testing-wrap thead tr:last-child th", (els) => els.map((el) => el.textContent.trim()));
      if (heads.some((name) => /^[0-9a-z]{1,2}$/.test(name))) throw new Error(`A test has only a code: ${heads.join(", ")}`);
      await tall("sales tested", 1500, 1900);
      for (const [part, by] of [["the documents", 900], ["the tests", 2100]]) {
        await page.evaluate((to) => { document.querySelector(".wp750-testing-wrap").scrollLeft = to; }, by);
        await tall(`sales tested, ${part}`, 1500, 1900);
      }
    });
    await step("choose the credit notes", () => choose("700.75", ["4030"], "debit", "systematic_count", CREDITS));
    await step("test each credit note", async () => {
      const count = await testItems("credit", creditFor);
      if (count !== CREDITS) throw new Error(`${count} credit notes are listed, not ${CREDITS}.`);
      for (const [name, value] of Object.entries({ first: "CN-301", last: "CN-312", count: "12", material: "0", basis: "12", sample: String(CREDITS), nth: "2 to 3" })) await field(`tst.credit_testing.${name}`, value);
      await saved();
      await tall("credit notes tested", 1000, 1900);
    });
    await step("invoice cut-off", () => cutoff("invoice", 4, cutoffBefore, INVOICES_AFTER));
    await step("credit note cut-off", () => cutoff("credit", 1, () => CREDITS_BEFORE, CREDITS_AFTER));
    await step("the client's correction", async () => {
      await nav("review"); await hub("exceptions");
      await page.click("#btnAddJournal");
      await page.fill("#jnDr", JOURNAL.debit); await page.selectOption("#jnDrStmt", "PL");
      await page.fill("#jnCr", JOURNAL.credit); await page.selectOption("#jnCrStmt", "BS");
      await page.fill("#jnAmt", String(JOURNAL.amount)); await page.fill("#jnAssertion", "Cut-off"); await page.fill("#jnDesc", JOURNAL.why);
      await page.selectOption("#jnStatus", "Adjusted"); await page.fill("#jnPostRef", JOURNAL.evidence);
      await page.click("#mSaveJnl"); await toast(/saved/);
      for (;;) {
        const button = page.locator("[data-clear-ex]").first();
        if (!await button.count()) break;
        const words = await button.evaluate((el) => el.closest("tr").textContent);
        const found = words.includes(EXCEPTIONS[53760].actual) ? EXCEPTIONS[53760] : EXCEPTIONS[1200];
        await button.click();
        await page.fill("#exEvidence", found.evidence); await page.fill("#exNote", found.note); await page.selectOption("#exOutcome", found.outcome);
        await page.click("#mClearEx");
        await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
      }
      await saved();
      await shot("the correction and both errors", { fullPage: true });
    });
    await step("the VAT returns", async () => {
      await sheet("turnover_recon");
      for (const [period, work] of Object.entries(RETURNS)) for (const [name, value] of Object.entries(work)) await field(`vat.${period}.${name}`, value);
      for (const [index, work] of RECONCILING.entries()) {
        await page.click("[data-wp-recon-add]");
        const at = (name) => `[data-wp-recon-field="${name}"][data-wp-recon-idx="${index}"]`;
        await page.waitForSelector(at("item"));
        await page.fill(at("item"), work.item); await page.fill(at("amount"), String(work.amount));
        await page.selectOption(at("treatment"), work.treatment);
        await page.locator(`:is(${at("it14sdRef")}, ${at("taxReconRef")})`).fill(work.ref);
        await saved();
      }
      await tall("the VAT returns", 1300);
    });
    await step("conclude on each sheet", async () => {
      for (const [name, words] of Object.entries(SHEET_CONCLUSIONS)) { await sheet(name); await field(`concl.${name}`, words); await saved(); }
    });
    await step("write up each procedure", async () => {
      await sheet("procedures");
      const written = procedures(chosen.invoice, chosen.credit);
      for (const row of await page.locator("[data-proc]").all()) {
        const ref = (await row.locator(".proc-code").textContent()).trim();
        if (!written[ref]) throw new Error(`Nothing is written for ${ref}.`);
        await row.locator('[data-proc-field="result"]').fill(written[ref][0]);
        await row.locator('[data-proc-field="evidenceRef"]').fill(written[ref][1]);
        await row.locator("[data-proc-status]").selectOption("Tested");
      }
      await page.fill("#wpSectionConclusion", CONCLUSION);
      await saved();
    });
    await step("finish the other papers", async () => {
      await nav("workpapers");
      const proof = { 430: "Receivables ledger 2025", 720: "Purchase invoices and stock count 2025", 750: "Expense invoices 2025", 420: "Bank statements 2025", 400: "Bank statements 2025" };
      for (const code of await page.$$eval(".wp-index-section", (els) => els.map((el) => el.dataset.wpSelect))) {
        if (code === "700") continue;
        await page.click(`[data-wp-select="${code}"]`);
        await page.click('[data-wp-sheet="procedures"]');
        await page.waitForSelector(".proc-list");
        for (const row of await page.locator("[data-proc]").all()) {
          if (await row.locator("[data-proc-status]").inputValue() === "N/A") continue;
          await row.locator('[data-proc-field="result"]').fill("Agreed to the signed documents listed as evidence");
          await row.locator('[data-proc-field="evidenceRef"]').fill(proof[code] || "Share register");
          await row.locator("[data-proc-status]").selectOption("Tested");
        }
        await page.fill("#wpSectionConclusion", "The balance is fairly stated");
        await saved();
      }
    });
    await step("complete the audit", () => complete(debits(TB) - JOURNAL.amount, "Client documents", 2025));
    await step("reportable irregularities", async () => {
      const at = "#rec-reportableIrregularities-";
      await page.selectOption(`${at}conclusion`, { index: 1 });
      await page.fill(`${at}by`, "Thandi Partner"); await page.fill(`${at}date`, "2026-02-27");
      await page.fill(`${at}basis`, "Read the minutes, the loan agreements and all year-end journals. Nothing unlawful by management came up.");
      await saved();
    });
    await step("check totals and names", checks);
    await step("submit for review", () => sign("prepared"));
    await step("record every review check", recordChecks);
    await step("nothing is left to finish", async () => { const gaps = await left(); if (gaps.length) throw new Error(`Still left: ${gaps.join(" | ")}`); });
    await step("senior review and partner sign-off", async () => { await sign("reviewed"); await role("partner", "Thandi Partner"); await sign("final"); });
    await step("the signed paper as a workbook", async () => {
      await workbook("700");
      for (const name of await page.$$eval(".wb-tab", (els) => els.map((el) => el.dataset.sheet))) {
        await page.click(`.wb-tab[data-sheet="${name}"]`);
        const wrong = await page.$$eval(".wb-cells .wb-cell", (els) => els.map((el) => el.textContent).filter((said) => /^#(VALUE|NAME|DIV)/.test(said)));
        if (wrong.length) throw new Error(`${name} shows ${wrong[0]}.`);
        await tall(`workbook ${name}`, 1500);
      }
      await page.click('[data-paper-view="form"]');
    });
    await step("save the paper to Excel", async () => {
      await quiet();
      await page.click("#wpDetailExport"); await toast(/is saved in/);
      const copy = await page.request.get(new URL(await page.getAttribute("#toast a", "href"), app.url).href);
      if (!copy.ok()) throw new Error(`The copy did not open: ${copy.status()}.`);
      fs.writeFileSync(path.join(ui.dir, "revenue.xlsx"), await copy.body());
      const listed = await (await page.request.get(new URL("/api/engagements", app.url).href)).json();
      const { engagement: kept } = await (await page.request.get(new URL(`/api/engagements/${encodeURIComponent(listed.engagements[0].id)}`, app.url).href)).json();
      if (kept.samples.length !== SALES + CREDITS) throw new Error(`${kept.samples.length} items were kept.`);
      const total = kept.sections.find((one) => one.code === "700").leadSheet.totalCy;
      if (Math.abs(Math.abs(total) - 3335110) > 0.005) throw new Error(`Revenue is ${total} after the correction, not 3,335,110.`);
      fs.writeFileSync(path.join(ui.dir, "client-file.json"), JSON.stringify(kept));
    });
  } finally {
    await ui.close(); await app.stop();
  }
  return ui.run;
}
