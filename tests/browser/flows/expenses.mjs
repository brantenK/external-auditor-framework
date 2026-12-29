// The whole of one working paper, other expenses, filled in the way an auditor would and with a made-up client:
// the sample, every invoice, the errors found, the conclusion, the signatures and the Excel file.
import fs from "node:fs";
import path from "node:path";

import { openBrowser, startApp } from "../harness.mjs";
import { DOCUMENTS, EXCEPTIONS, GL, OCCURRENCE, PRIOR_TB, TB, invoiceFor } from "../expenses-work.mjs";
import { file, screens } from "../small-client.mjs";

const SAMPLED = ["6100", "6110", "6120", "6130", "6140", "6180"];

export default async function expenses() {
  const app = await startApp();
  const ui = await openBrowser("expenses");
  const { page, step, shot } = ui;
  const { nav, text, toast, quiet, saved, role, start, bringIn } = screens(ui, app);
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
  try {
    await step("start the client", () => start("Karoo Tools (Pty) Ltd", "za", "2025-12-31"));
    await step("bring in the figures", () => bringIn(TB, GL));
    await step("bring in last year", async () => {
      await page.click('[data-import-kind="py"]');
      await page.setInputFiles("#impFile", file("Trial balance 2024.csv", PRIOR_TB));
      await page.waitForFunction(() => !document.getElementById("impSubmit").disabled);
      await quiet(); await page.click("#impSubmit"); await toast(/brought in/);
    });
    await step("fill the lead sheets", async () => { await page.click("#tbFillLeadSheets"); await saved(); });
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
      const ids = await page.$$eval("[data-occ-open]", (els) => els.map((el) => [el.dataset.occOpen, el.closest("tr").querySelector(".occ-ref").textContent.trim()]));
      if (ids.length !== 14) throw new Error(`${ids.length} items are listed, not 14.`);
      for (const [at, [id, reference]] of ids.entries()) {
        const seen = invoiceFor(reference);
        chosen.push(reference);
        await page.click(`[data-occ-open="${id}"]`);
        await page.waitForSelector(".occ-edit");
        for (const kind of ["doc", "work"]) {
          for (const [name, value] of Object.entries(seen[kind])) {
            if (["answer", "exception"].includes(name) || value === undefined) continue;
            await page.fill(`.occ-edit [data-wp-${kind}="${name}"]`, String(value));
          }
        }
        await page.keyboard.press("Tab");
        const answer = seen.work.answer || (seen.alternative ? seen.reason : /not registered/.test(seen.work.vatCorrect || "") ? "The invoice and the tax authority's search show no VAT number. No VAT was claimed." : "");
        if (answer) { await page.waitForSelector('.occ-edit [data-wp-work="answer"]'); await page.fill('.occ-edit [data-wp-work="answer"]', answer); await page.keyboard.press("Tab"); }
        if (at === 0) await shot("filling in one invoice");
        const found = EXCEPTIONS[seen.work.exception];
        if (found) {
          await page.waitForSelector(".occ-edit [data-sample-exception]");
          await page.waitForTimeout(400);
          await page.click(".occ-edit [data-sample-exception]");
          await page.fill("#exAssert", found.assertion);
          await page.fill("#exSource", found.source); await page.fill("#exExp", found.expected); await page.fill("#exAct", found.actual);
          await page.fill("#exVar", seen.work.exception);
          await page.click("#mSaveEx");
          await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
          const option = await page.$$eval(".occ-edit [data-occ-exception] option", (els, actual) => els.find((el) => el.textContent.includes(actual.slice(0, 30)))?.value, found.actual);
          if (!option) throw new Error("The new exception is not in the list.");
          await page.selectOption(".occ-edit [data-occ-exception]", option);
          await page.waitForTimeout(400);
          await shot(`an error found ${seen.work.exception}`);
        }
        await page.click(`[data-occ-open="${id}"]`);
        await page.waitForFunction(() => !document.querySelector(".occ-edit"));
      }
      await saved();
      console.log(`sampled: ${chosen.join(" ")}`);
    });
    await step("conclude on occurrence", async () => {
      await page.fill('[data-wp-block-prop="occurrenceConclusion"]', OCCURRENCE);
      await saved();
      if (/Queries without an answer/.test(await text(".occ-facts"))) throw new Error("A query is still open.");
      await page.evaluate(() => document.querySelector(".occ")?.scrollIntoView());
      await shot("occurrence sheet");
      const wide = await page.evaluate(() => { const box = document.querySelector(".occ-table").parentElement; return box.scrollWidth - box.clientWidth; });
      if (wide > 1) throw new Error(`The occurrence table is ${wide} pixels wider than the page on a laptop.`);
      await tall("occurrence sheet whole", 1900);
    });
    await step("results reach the list of samples", async () => {
      await sheet("procedures");
      const results = await page.$$eval('#sampleTestsCard [data-sample-field="result"]', (els) => els.map((el) => el.value));
      const count = (value) => results.filter((one) => one === value).length;
      if (count("Verified") !== 11 || count("Exception") !== 2) throw new Error(`Results: ${results.join(", ")}`);
    });
    await step("save the paper to Excel", async () => {
      await quiet();
      await page.click("#wpDetailExport"); await toast(/is saved in/);
      const copy = await page.request.get(new URL(await page.getAttribute("#toast a", "href"), app.url).href);
      if (!copy.ok()) throw new Error(`The copy did not open: ${copy.status()}.`);
      fs.writeFileSync(path.join(ui.dir, "other-expenses.xlsx"), await copy.body());
    });
  } finally {
    await ui.close(); await app.stop();
  }
  return ui.run;
}
