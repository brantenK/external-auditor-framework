// The same screens with a big ledger. The limits are generous for a slow build machine: they catch a
// screen that has become unusable, and the printed times show the trend.
import { openBrowser, startApp } from "../harness.mjs";
import { screens } from "../small-client.mjs";

const LINES = 50000;

function books() {
  const cents = (value) => (value / 100).toFixed(2);
  const accounts = [["1000", "Cash at Bank - Current Account"], ["1100", "Trade Receivables"], ["4000", "Revenue - Sales"],
    ...Array.from({ length: 40 }, (_, i) => [String(5300 + i * 10), `Operating expense ${i + 1}`])];
  const totals = new Map(accounts.map(([code]) => [code, 0]));
  const names = new Map(accounts);
  const rows = ["date,reference,accountCode,accountName,description,debit,credit"];
  for (let i = 0; i < LINES / 2; i += 1) {
    const amount = 1000 + ((i * 7919) % 900000);
    const [dr, cr] = i % 3 === 0 ? ["1100", "4000"] : i % 3 === 1 ? ["1000", "1100"] : [accounts[3 + (i % 40)][0], "1000"];
    const date = `2026-${String(1 + (i % 12)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`;
    totals.set(dr, totals.get(dr) + amount);
    totals.set(cr, totals.get(cr) - amount);
    rows.push(`${date},DOC-${i},${dr},${names.get(dr)},Entry ${i},${cents(amount)},0`, `${date},DOC-${i},${cr},${names.get(cr)},Entry ${i},0,${cents(amount)}`);
  }
  const tb = ["accountCode,accountName,debit,credit", ...accounts.map(([code, name]) => {
    const value = totals.get(code);
    return `${code},${name},${value > 0 ? cents(value) : 0},${value < 0 ? cents(-value) : 0}`;
  })];
  return [tb.join("\n"), rows.join("\n")];
}

export default async function large() {
  const app = await startApp();
  const ui = await openBrowser("large");
  const { page, step, time } = ui;
  const { nav, saved, workbook, start, bringIn } = screens(ui, app);
  const within = async (label, limit, fn) => {
    await time(label, fn);
    if (ui.run.timings[label] > limit) throw new Error(`${label} took ${ui.run.timings[label]} ms.`);
  };
  try {
    await step("start a client", () => start("Highveld Wholesale Ltd"));
    await step("bring in a large ledger", () => within(`bring in ${LINES} ledger lines and compare`, 120000, () => bringIn(...books(), 120000)));
    await step("fill lead sheets", async () => {
      await page.click("#tbFillLeadSheets");
      await saved();
    });
    await step("open the papers", () => within("open the papers with a large ledger", 15000, async () => {
      await nav("workpapers");
      await page.waitForSelector(".wp-index-section");
    }));
    await step("open one paper", () => within("open one paper with a large ledger", 5000, async () => {
      await page.click('.wp-index-section[data-wp-select="750"]');
      await page.waitForSelector("#wpSheetBody");
    }));
    await step("type and save", () => within("save one change with a large ledger", 20000, async () => {
      await page.click('[data-wp-sheet="procedures"]');
      await page.locator('[data-proc-field="result"]').first().fill("Agreed to the invoice");
      await saved();
    }));
    await step("open the workbook", () => within("open one paper as a workbook with a large ledger", 20000, async () => { await workbook("750"); }));
    await step("type in the workbook", () => within("show and save one cell with a large ledger", 25000, async () => {
      await page.locator(".wb-cell.is-typed").nth(2).click();
      await page.keyboard.type("Typed with a large ledger");
      await page.keyboard.press("Enter");
      await saved();
    }));
    await step("reload", () => within("reload the app with a large ledger", 20000, async () => {
      await page.reload();
      await page.waitForSelector(".wp-index-section, .home-stages, .file-home");
    }));
    await step("choose a sample", () => within("list a large ledger for sampling", 15000, async () => {
      await nav("data");
      await page.click("#btnRunSample");
      await page.selectOption("#dataSampleSection", "700");
      await page.waitForFunction(() => /items? to choose from/.test(document.getElementById("dataSampleCount").textContent), null, { timeout: 15000 });
    }));
  } finally {
    await ui.close();
    await app.stop();
  }
  return ui.run;
}
