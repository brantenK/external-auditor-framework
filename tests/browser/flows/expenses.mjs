// The whole of one working paper, other expenses, filled in the way an auditor would and with a made-up client:
// the sample, every invoice, the errors found, the conclusion, the signatures and the Excel file.
import fs from "node:fs";
import path from "node:path";

import { openBrowser, startApp } from "../harness.mjs";
import { AFTER_YEAR_END, BEFORE_YEAR_END, CLASSES, COMMENTARY, CONCLUSION, COVER, CUTOFF, DISCLOSURE, DOCUMENTS, EXCEPTIONS, GL, JOURNALS, MATTERS, MONTHS, OCCURRENCE, PRIOR_TB, PROCEDURES, RISK, SHEET_CONCLUSIONS, TB, debits, december, invoiceFor } from "../expenses-work.mjs";
import { file, screens } from "../small-client.mjs";
import { wholeFile } from "../whole-file.mjs";

const SAMPLED = ["6100", "6110", "6120", "6130", "6140", "6180"];

export default async function expenses() {
  const app = await startApp();
  const ui = await openBrowser("expenses");
  const { page, step, shot } = ui;
  const { nav, hub, text, toast, quiet, saved, role, start, bringIn, workbook } = screens(ui, app);
  const { left, plan, complete, checks, sign, recordChecks } = wholeFile(ui, app);
  const sheet = async (name) => {
    await nav("workpapers");
    await page.click('[data-wp-select="750"]');
    await page.click(`[data-wp-sheet="${name}"]`);
    await page.waitForSelector(`[data-wp-sheet="${name}"][aria-selected="true"]`);
  };
  // One picture of a whole sheet, however long it is.
  const tall = async (name, height) => {
    await page.setViewportSize({ width: 1366, height });
    await page.waitForTimeout(300);
    await shot(name);
    await page.setViewportSize({ width: 1366, height: 768 });
  };
  const names = new Map(TB.trim().split("\n").slice(1).map((line) => [line.slice(5).replace(/"/g, "").replace(/,[\d.]+,[\d.]+$/, ""), line.slice(0, 4)]));
  const codeOf = (name) => { if (!names.has(name)) throw new Error(`No account is called ${name}.`); return names.get(name); };
  try {
    await step("start the client", () => start("Karoo Tools (Pty) Ltd", "za", "2025-12-31"));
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
      await page.fill("#matOm", "45000"); await page.fill("#matPm", "33750"); await page.fill("#matCt", "2250");
      await page.click("#btnSaveEngagement"); await saved();
      await role("preparer", "Sipho Preparer");
    });
    await step("plan the audit", async () => {
      await plan("Client documents", 2025);
      await page.click("#btnAddRisk");
      const risk = (field) => page.locator(`[data-risk="1"][data-risk-field="${field}"]`);
      await risk("section").selectOption(RISK.section);
      await risk("description").fill(RISK.description);
      await risk("response").fill(RISK.response);
      await saved();
    });
    await step("occurrence sheet before a sample", async () => { await sheet("occurrence"); await shot("occurrence sheet before a sample"); });
    await step("choose the sample", async () => {
      await page.click("[data-occ-sample]");
      await page.click("#btnRunSample");
      await page.selectOption("#dataSampleSection", "750");
      await page.waitForSelector("[data-sample-account]");
      for (const box of await page.locator("[data-sample-account]").all()) await box.setChecked(SAMPLED.includes(await box.inputValue()));
      await page.selectOption("#dataSampleMethod", "monetary_unit");
      await page.fill("#dataSampleSize", "14");
      await shot("choose the expenses sample");
      await quiet();
      await page.click("#dataSampleSubmit");
      await toast(/chosen for/);
      await saved();
    });
    const chosen = [];
    await step("fill in each invoice", async () => {
      await sheet("occurrence");
      const ids = await page.$$eval("[data-occ-row]", (els) => els.map((el) => [el.dataset.occRow, el.querySelector(".occ-ref").textContent.trim()]));
      if (ids.length !== 14) throw new Error(`${ids.length} items are listed, not 14.`);
      for (const [at, [id, reference]] of ids.entries()) {
        const seen = invoiceFor(reference);
        chosen.push(reference);
        const row = `[data-occ-row="${id}"]`, ask = `[data-occ-ask="${id}"]`;
        for (const kind of ["doc", "work"]) {
          for (const [name, value] of Object.entries(seen[kind])) {
            if (["answer", "exception"].includes(name) || value === undefined) continue;
            await page.fill(`${row} [data-wp-${kind}="${name}"]`, String(value));
          }
        }
        await page.keyboard.press("Tab");
        const answer = seen.work.answer || (seen.alternative ? seen.reason : /not registered/.test(seen.work.vatCorrect || "") ? "The invoice and the tax authority's search show no VAT number. No VAT was claimed." : "");
        await page.waitForTimeout(150);
        if (answer) { await page.fill(`:is(${row}, ${ask}) [data-wp-work="answer"]`, answer); await page.keyboard.press("Tab"); }
        if (at === 0) await shot("filling in one invoice");
        const found = EXCEPTIONS[seen.work.exception];
        if (found) {
          await page.waitForSelector(`${ask} [data-sample-exception]`);
          await page.waitForTimeout(400);
          await page.click(`${ask} [data-sample-exception]`);
          await page.fill("#exAssert", found.assertion);
          await page.fill("#exSource", found.source); await page.fill("#exExp", found.expected); await page.fill("#exAct", found.actual);
          await page.fill("#exVar", seen.work.exception);
          await page.click("#mSaveEx");
          await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
          const option = await page.$$eval(`${ask} [data-occ-exception] option`, (els, actual) => els.find((el) => el.textContent.includes(actual.slice(0, 30)))?.value, found.actual);
          if (!option) throw new Error("The new exception is not in the list.");
          await page.selectOption(`${ask} [data-occ-exception]`, option);
          await page.waitForTimeout(400);
          await shot(`an error found ${seen.work.exception}`);
        }
      }
      await saved();
      console.log(`sampled: ${chosen.join(" ")}`);
    });
    await step("conclude on occurrence", async () => {
      await page.fill('[data-wp-block-prop="occurrenceConclusion"]', OCCURRENCE);
      const covers = await page.$$eval('[data-wp-field^="occ.cover."]', (els) => els.map((el) => [el.dataset.wpField, el.closest("tr").cells[0].textContent.trim()]));
      for (const [field, name] of covers) await page.fill(`[data-wp-field="${field}"]`, COVER[codeOf(name)]);
      await saved();
      if (/Queries without an answer/.test(await text(".occ-facts"))) throw new Error("A query is still open.");
      await page.evaluate(() => document.querySelector(".occ")?.scrollIntoView());
      await shot("occurrence sheet");
      // Every test under its own name, and none of them hidden: the table scrolls sideways and the first column stays.
      const heads = await page.$$eval(".occ-table thead tr:last-child th", (els) => els.map((el) => el.textContent.trim()));
      for (const name of ["VAT treated correctly", "Recalculate VAT", "Invoice casts", "Capital in nature", "In name of company", "Classification correct", "In this financial year", "Goods or services received", "Approved by the client", "Evidence"]) {
        if (!heads.includes(name)) throw new Error(`The column ${name} is missing.`);
      }
      if (/Not tested/.test(await text(".occ-wrap"))) throw new Error("An item still says Not tested.");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (wide > 1) throw new Error(`The page itself scrolls ${wide} pixels sideways.`);
      await page.evaluate(() => { document.querySelector(".occ-wrap").scrollLeft = 1100; });
      await shot("occurrence sheet, scrolled to the work done");
      const stays = await page.evaluate(() => document.querySelector(".occ-first").getBoundingClientRect().left - document.querySelector(".occ-wrap").getBoundingClientRect().left);
      if (Math.abs(stays) > 3) throw new Error("The item column does not stay in view.");
      await page.evaluate(() => { document.querySelector(".occ-wrap").scrollLeft = 0; });
      await page.click("[data-occ-all]");
      if ((await page.locator(".occ-tests[open]").count()) !== 14) throw new Error("The tests of each item do not open.");
      await quiet(); await tall("what was tested on each item", 9000);
      await page.setViewportSize({ width: 1700, height: 2900 });
      await page.waitForTimeout(300);
      for (const [part, column] of [["ledger and invoice", 1], ["invoice amounts", 10], ["work done", 16], ["more work done", 22]]) {
        await page.evaluate((at) => {
          const box = document.querySelector(".occ-wrap"), first = box.querySelector(".occ-first");
          const cell = box.querySelector(`thead tr:last-child th:nth-child(${at + 1})`);
          box.scrollLeft += cell.getBoundingClientRect().left - first.getBoundingClientRect().right;
        }, column - 1);
        await shot(`occurrence sheet, ${part}`);
      }
      await page.evaluate(() => { document.querySelector(".occ-wrap").scrollLeft = 0; });
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.click("[data-occ-all]");
    });
    await step("results reach the list of samples", async () => {
      await sheet("procedures");
      const results = await page.$$eval('#sampleTestsCard [data-sample-field="result"]', (els) => els.map((el) => el.value));
      const count = (value) => results.filter((one) => one === value).length;
      if (count("Verified") !== 11 || count("Exception") !== 2) throw new Error(`Results: ${results.join(", ")}`);
    });
    await step("the provision is supported another way", async () => {
      const row = '#sampleTestsCard tr[data-sample-id]:has-text("JNL-MAN-2025-03-01")';
      await page.locator(row).first().locator('[data-sample-field="result"]').selectOption("Alternative");
      const more = page.locator("#sampleTestsCard .sample-more");
      await more.locator('[data-sample-field="alternativeReason"]').fill(invoiceFor("JNL-MAN-2025-03-01").reason);
      await more.locator('[data-sample-field="alternativeSupport"]').fill("Attorney letter 14 January 2026");
      await more.locator('[data-sample-field="reviewedBy"]').fill("Lerato Reviewer");
      await saved();
    });
    await step("write up each procedure", async () => {
      for (const row of await page.locator("[data-proc]").all()) {
        const ref = (await row.locator(".proc-code").textContent()).trim();
        const done = PROCEDURES[ref];
        if (!done) throw new Error(`Nothing is written for ${ref}.`);
        await row.locator('[data-proc-field="result"]').fill(done[0]);
        await row.locator('[data-proc-field="evidenceRef"]').fill(done[1]);
        await row.locator("[data-proc-status]").selectOption("Tested");
      }
      await page.fill("#wpSectionConclusion", CONCLUSION);
      await saved();
    });
    await step("explain the movements", async () => {
      await sheet("analytical");
      for (const [code, words] of Object.entries(COMMENTARY)) await page.fill(`[data-wp-commentary="${code}"]`, words);
      await saved();
    });
    await step("cut-off", async () => {
      await sheet("cutoff");
      for (const [code, finding] of Object.entries(CUTOFF)) {
        for (const [key, value] of Object.entries({ ...december(code), finding })) await page.fill(`[data-wp-acct-cutoff="${key}"][data-wp-acct-code="${code}"]`, value);
      }
      await saved();
    });
    await step("list the entries around year end", async () => {
      const field = (side, at, key) => `[data-wp-entry="${key}"][data-wp-entry-side="${side}"][data-wp-entry-at="${at}"]`;
      await page.click("[data-wp-entry-bring]"); await toast(/21 ledger entries are listed/);
      await page.waitForSelector(field("before", 20, "docNo"));
      const refs = await page.$$eval('[data-wp-entry="glRef"][data-wp-entry-side="before"]', (els) => els.map((el) => el.value));
      for (const [at, ref] of refs.entries()) {
        const work = BEFORE_YEAR_END[ref];
        if (!work) throw new Error(`${ref} is listed, and it is not a December entry on these accounts.`);
        for (const [index, key] of ["docNo", "docDate", "servicePeriod", "evidenceRef", "comments"].entries()) await page.fill(field("before", at, key), work[index]);
        await page.selectOption(field("before", at, "correctPeriod"), "Y");
      }
      await saved();
      for (const [at, work] of AFTER_YEAR_END.entries()) {
        await page.click('[data-wp-entry-add="after"]');
        await page.waitForSelector(field("after", at, "account"));
        for (const [index, key] of ["account", "details", "glDate", "amount", "docNo", "docDate", "servicePeriod", "comments"].entries()) await page.fill(field("after", at, key), String(work[index]));
        await page.fill(field("after", at, "glRef"), "In the 2026 ledger"); await page.fill(field("after", at, "evidenceRef"), "Invoices received January 2026");
        await page.selectOption(field("after", at, "correctPeriod"), "Y");
        await saved();
      }
      await page.click("[data-wp-entry-bring]"); await toast(/already listed/);
    });
    await step("completeness", async () => {
      await sheet("completeness");
      await page.fill('[data-wp-field="cmp.months"]', MONTHS);
      await saved();
    });
    await step("journals, related parties and matters", async () => {
      await sheet("journals");
      for (const [key, value] of Object.entries(JOURNALS)) await page.fill(`[data-wp-field="${key}"]`, value);
      for (const [at, matter] of MATTERS.entries()) {
        await page.click("[data-wp-matter-add]");
        await page.waitForSelector(`[data-wp-matter-field="matter"][data-wp-matter-idx="${at}"]`);
        for (const key of ["matter", "amount", "why", "status"]) await page.fill(`[data-wp-matter-field="${key}"][data-wp-matter-idx="${at}"]`, matter[key]);
        await saved();
      }
      await sheet("presentation");
      for (const [at, matter] of MATTERS.entries()) await page.fill(`[data-wp-matter-field="to"][data-wp-matter-idx="${at}"]`, matter.to);
      await saved();
    });
    await step("where each class is disclosed", async () => {
      await sheet("disclosure");
      const rows = await page.$$eval("[data-wp-class-disclosure]", (els) => els.map((el) => [el.dataset.wpClassDisclosure, el.closest("tr").cells[1].textContent.trim()]));
      for (const [ref, name] of rows) await page.fill(`[data-wp-class-disclosure="${ref}"]`, DISCLOSURE[codeOf(name)] || "Note 14, expenses by nature");
      await saved();
    });
    await step("conclude on each sheet", async () => {
      for (const [name, words] of Object.entries(SHEET_CONCLUSIONS)) { await sheet(name); await page.fill(`[data-wp-field="concl.${name}"]`, words); await saved(); }
    });
    await step("conclude on each class tested", async () => {
      await sheet("schedules");
      const rows = await page.$$eval("tr[data-wp-class]", (els) => els.map((el) => [el.dataset.wpClass, el.cells[1].textContent.trim()]));
      for (const [ref, name] of rows) {
        const words = CLASSES[codeOf(name)];
        if (!words) continue;
        await page.click(`tr[data-wp-class="${ref}"]`);
        await page.fill(`[data-wp-class-conclusion="${ref}"]`, words);
        await saved();
      }
    });
    await step("settle both errors", async () => {
      await nav("review"); await hub("exceptions");
      await page.click("#btnAddJournal");
      await page.fill("#jnDr", "3100 Retained Earnings"); await page.selectOption("#jnDrStmt", "BS");
      await page.fill("#jnCr", "6120 Operating Expenses - Audit, Legal and Professional"); await page.selectOption("#jnCrStmt", "PL");
      await page.fill("#jnAmt", "28000"); await page.fill("#jnAssertion", "Cut-off");
      await page.fill("#jnDesc", "Last year's audit fee expensed in 2025, EXC-0001");
      await page.selectOption("#jnStatus", "Waived");
      await page.click("#mSaveJnl"); await toast(/saved/);
      for (;;) {
        const button = page.locator("[data-clear-ex]").first();
        if (!await button.count()) break;
        const words = await button.evaluate((el) => el.closest("tr").textContent);
        const found = Object.values(EXCEPTIONS).find((one) => words.includes(one.actual));
        await button.click();
        await page.fill("#exEvidence", found.evidence); await page.fill("#exNote", found.note); await page.selectOption("#exOutcome", found.outcome);
        await page.click("#mClearEx");
        await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
      }
      await saved();
      await shot("both errors settled");
      const found = await text("#mainContent");
      if (!/Not corrected\. If corrected, profit would be 28,000\.00 higher/.test(found)) throw new Error("The effect of the error that was not corrected is missing.");
    });
    await step("finish the other papers", async () => {
      await nav("workpapers");
      const proof = { 700: "Sales invoices and timesheets 2025", 420: "Bank statements 2025", 400: "Bank statements 2025" };
      for (const code of await page.$$eval(".wp-index-section", (els) => els.map((el) => el.dataset.wpSelect))) {
        if (code === "750") continue;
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
    await step("complete the audit", () => complete(debits(TB), "Client documents", 2025));
    await step("reportable irregularities", async () => {
      const at = "#rec-reportableIrregularities-";
      await page.selectOption(`${at}conclusion`, { index: 1 });
      await page.fill(`${at}by`, "Thandi Partner"); await page.fill(`${at}date`, "2026-02-27");
      await page.fill(`${at}basis`, "Read the minutes, the legal letter and all six year-end journals. Nothing unlawful by management came up.");
      await saved();
    });
    await step("check totals and names", checks);
    await step("submit for review", () => sign("prepared"));
    await step("record every review check", recordChecks);
    await step("nothing is left to finish", async () => { const gaps = await left(); if (gaps.length) throw new Error(`Still left: ${gaps.join(" | ")}`); });
    await step("senior review and partner sign-off", async () => { await sign("reviewed"); await role("partner", "Thandi Partner"); await sign("final"); });
    await step("every sheet of the signed paper", async () => {
      for (const [name, height] of [["lead", 1000], ["procedures", 4200], ["disclosure", 1000], ["analytical", 1200], ["occurrence", 3150], ["schedules", 2200], ["completeness", 1750], ["cutoff", 1100], ["journals", 1100], ["presentation", 900], ["conclusion", 900]]) {
        await sheet(name);
        await tall(`signed ${name}`, height);
      }
    });
    await step("the signed paper as a workbook", async () => {
      await workbook("750");
      const names = await page.$$eval(".wb-tab", (els) => els.map((el) => el.dataset.sheet));
      for (const name of names) {
        await page.click(`.wb-tab[data-sheet="${name}"]`);
        const wrong = await page.$$eval(".wb-cells .wb-cell", (els) => els.map((el) => el.textContent).filter((said) => /^#(VALUE|NAME|DIV)/.test(said)));
        if (wrong.length) throw new Error(`${name} shows ${wrong[0]}.`);
        await shot(`workbook ${name}`);
      }
      await page.click('.wb-tab[data-sheet^="750 Lead"]');
      await page.selectOption("[data-goto]", { index: 4 });
      await shot("workbook procedures");
      for (const [name, height] of [["750 Lead sheet", 3300], ["750.40 Occurrence testing", 1500], ["750.60 Cut-off", 2100]]) {
        await page.click(`.wb-tab[data-sheet="${name}"]`);
        await tall(`whole workbook ${name}`, height);
      }
      await page.selectOption("[data-goto]", { label: "Items tested" });
      await page.evaluate(() => { document.querySelector(".wb-view").scrollLeft = 900; });
      await shot("workbook occurrence, scrolled to the work done");
      await page.click('[data-paper-view="form"]');
    });
    await step("save the paper to Excel", async () => {
      await quiet();
      await page.click("#wpDetailExport"); await toast(/is saved in/);
      const copy = await page.request.get(new URL(await page.getAttribute("#toast a", "href"), app.url).href);
      if (!copy.ok()) throw new Error(`The copy did not open: ${copy.status()}.`);
      fs.writeFileSync(path.join(ui.dir, "other-expenses.xlsx"), await copy.body());
      const listed = await (await page.request.get(new URL("/api/engagements", app.url).href)).json();
      const { engagement: kept } = await (await page.request.get(new URL(`/api/engagements/${encodeURIComponent(listed.engagements[0].id)}`, app.url).href)).json();
      if (kept.samples.length !== 14) throw new Error(`${kept.samples.length} sample items were kept, not 14.`);
      if (kept.samples.some((row) => row.paper !== "750.40")) throw new Error(`The sample is filed under ${kept.samples[0].paper}, not 750.40.`);
      fs.writeFileSync(path.join(ui.dir, "client-file.json"), JSON.stringify(kept));
    });
  } finally {
    await ui.close(); await app.stop();
  }
  return ui.run;
}
