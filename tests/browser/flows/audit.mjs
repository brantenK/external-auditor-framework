// A first-time auditor's path through the screens on the fictional 65-account client.
import fs from "node:fs";
import path from "node:path";

import { ROOT, openBrowser, startApp } from "../harness.mjs";

const FULL = path.join(ROOT, "examples", "apex-widgets-full-fy2026");
const csv = (name) => fs.readFileSync(path.join(FULL, name), "utf8");

export default async function audit() {
  const app = await startApp();
  const ui = await openBrowser("audit");
  const { page, step, shot, time } = ui;
  ui.expect(/422 .*\/import\?/);
  const nav = (group) => page.click(`.nav-tab[data-group="${group}"]`);
  const hub = (tab) => page.click(`#hubBar [data-tab="${tab}"]`);
  const quiet = () => page.evaluate(() => { document.getElementById("toast").textContent = ""; });
  const toast = async (re) => page.waitForFunction((src) => new RegExp(src, "i").test(document.getElementById("toast").textContent), re.source, { timeout: 60000 });
  const saved = async () => page.waitForFunction(() => document.getElementById("btnSendChanges").hidden, null, { timeout: 60000 });
  const save = async (label) => {
    await time(label, async () => { await saved(); });
  };
  const engagement = async () => (await app.api("/api/engagements")).engagements;
  try {
    await step("first open", async () => {
      await page.goto(app.url);
      await page.waitForSelector("#btnWelcomeNew");
    });
    for (const [group] of [["home"], ["workpapers"], ["review"], ["data"], ["settings"]]) {
      await step(`empty ${group}`, async () => { await nav(group); await page.waitForTimeout(300); });
    }
    await step("standards library", async () => { await page.click('.nav-footer-link'); await page.waitForTimeout(300); });
    await step("new client form", async () => { await page.click("#btnNewCompany"); await page.waitForSelector("#ncName"); });
    await step("new client form rejects blanks", async () => { await page.click("#mCreateAndFolder"); await page.waitForTimeout(200); });
    await step("create client", async () => {
      await page.fill("#ncName", "Apex Widgets Ltd");
      await page.fill("#ncYe", "2026-12-31");
      await page.selectOption("#ncCurrency", "ZAR");
      await shot("client form filled");
      await time("create client", async () => { await page.click("#mCreateAndFolder"); await toast(/is ready/); });
      const [eng] = await engagement();
      if (eng.currency !== "ZAR") throw new Error(`The client was created in ${eng.currency}, not ZAR.`);
    });
    for (const [group] of [["home"], ["workpapers"], ["review"], ["data"], ["settings"]]) {
      await step(`new client ${group}`, async () => { await nav(group); await page.waitForTimeout(500); await shot(`new client ${group} full`, { fullPage: true }); });
    }
    const choose = async (kind, file) => {
      await page.click(`[data-import-kind="${kind}"]`);
      await page.setInputFiles("#impFile", typeof file === "string" ? path.join(FULL, file) : file);
    };
    const ready = () => page.waitForFunction(() => !document.getElementById("impSubmit").disabled, null, { timeout: 30000 });
    await step("import wrong file", async () => {
      await nav("data");
      await choose("tb", { name: "Holiday photos.csv", mimeType: "text/csv", buffer: Buffer.from("name,colour\nbeach,blue\n") });
      await page.waitForSelector("#impPreview .banner-danger");
      await shot("import wrong file");
      await page.setInputFiles("#impFile", { name: "accounts.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
      await page.waitForFunction(() => /Excel \(\.xlsx\) or CSV/.test(document.getElementById("impPreview").textContent));
      await page.click("#mClose");
    });
    await step("import with bad rows names the rows", async () => {
      const rows = "accountCode,accountName,debit,credit\n1000,Bank,100,0\n2000,Loan,=A1,5\n";
      await choose("tb", { name: "Trial balance draft.csv", mimeType: "text/csv", buffer: Buffer.from(rows) });
      await page.waitForFunction(() => /Row 3/.test(document.getElementById("impPreview").textContent));
      await page.click("#mClose");
    });
    await step("choose the trial balance", async () => { await choose("tb", "trial-balance.xlsx"); await ready(); });
    await step("bring in the trial balance", () => time("bring in a 65-account trial balance", async () => { await page.click("#impSubmit"); await toast(/Trial balance brought in/); }));
    await step("choose the ledger", async () => { await choose("gl", "general-ledger.csv"); await ready(); });
    await step("bring in the ledger and compare", () => time("bring in an 816-line ledger and compare", async () => { await page.click("#impSubmit"); await toast(/65 accounts compared to the ledger. They all agree/); }));
    await step("bring in last year's trial balance", async () => { await choose("py", "prior-trial-balance.csv"); await ready(); await page.click("#impSubmit"); await toast(/Last year's trial balance brought in/); });
    await step("bring in the customer ageing", async () => { 
      await choose("subledger", "customer-age-analysis.xlsx");
      await page.waitForFunction(() => /Paste Special/.test(document.getElementById("impPreview").textContent));
      await shot("ageing with formulas");
      await page.setInputFiles("#impFile", path.join(FULL, "customer-age-analysis.csv")); await ready(); if (!/90 days/.test(await page.textContent("#impPreview"))) throw new Error("The ageing columns are not shown."); await shot("ageing preview"); await page.click("#impSubmit"); await toast(/ageing brought in/); });
    await step("replace the trial balance", async () => {
      const text = csv("trial-balance.csv").replace("1000,Cash at Bank - Main Operating Account", "1000,Cash at Bank - Main Account");
      await choose("tb", { name: "trial-balance corrected.csv", mimeType: "text/csv", buffer: Buffer.from(text) });
      await page.click("#impReplace");
      await ready();
      await page.click("#impSubmit");
      await page.waitForSelector(".dialog-problem:not([hidden])");
      await page.fill("#impReplaceReason", "Client corrected an account name");
      await shot("replace a file");
      await page.click("#impSubmit");
      await toast(/65 accounts compared/);
    });
    await step("data page after import", async () => {
      await shot("data page full", { fullPage: true });
      await page.click("#btnReconAll");
      await shot("all accounts", { fullPage: true });
    });
    await step("fill lead sheets", async () => {
      await page.click("#tbFillLeadSheets");
      await page.waitForTimeout(500);
      await shot("filled lead sheets", { fullPage: true });
      await save("save lead sheets");
    });
    await step("work papers list", async () => {
      await nav("workpapers");
      await page.waitForSelector(".wp-index-item[data-wp-select]");
      await time("open a lead sheet", async () => { await page.click('[data-wp-select="430"]').catch(() => page.locator("[data-wp-select]").nth(4).click()); });
    });
    const codes = await page.$$eval("[data-wp-select]", (els) => els.map((el) => el.dataset.wpSelect));
    for (const code of codes) {
      await step(`paper ${code}`, async () => { await page.click(`[data-wp-select="${code}"]`); await page.waitForTimeout(150); });
    }
    for (const code of ["750", "700", codes.find((c) => /A05|430/.test(c)), codes.find((c) => /A07|420/.test(c))].filter((c) => codes.includes(c))) {
      await page.click(`[data-wp-select="${code}"]`);
      const sheets = await page.$$eval("[data-wp-sheet]", (els) => els.map((el) => el.dataset.wpSheet));
      for (const sheet of sheets) {
        await step(`${code} sheet ${sheet}`, async () => {
          await page.click(`[data-wp-sheet="${sheet}"]`);
          await page.waitForTimeout(150);
          await page.locator("#wpSheetBody").screenshot({ path: path.join(ui.dir, `sheet-${code}-${sheet.replace(/\W/g, "_")}.jpg`), type: "jpeg", quality: 75 });
        });
      }
    }
    await step("type in a schedule with the keyboard", async () => {
      await page.click('[data-wp-select="750"]');
      await page.click('[data-wp-sheet="conclusion"]');
      const box = page.locator("#wpSheetBody textarea, #wpSheetBody input").first();
      await box.focus();
      await page.keyboard.type("Typed from the keyboard");
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => document.activeElement === document.body);
      if (focused) throw new Error("Tab lost the cursor: focus went back to the page.");
    });
    await step("keyboard through a vouching row", async () => {
      await page.click('[data-wp-sheet="schedules"], [data-wp-sheet="occurrence"]');
      const box = page.locator("[data-wp-doc]").first();
      await box.focus();
      await page.keyboard.type("2026-03-01");
      await page.keyboard.press("Tab");
      await page.waitForTimeout(200);
      if (await page.evaluate(() => document.activeElement === document.body)) throw new Error("Tab lost the cursor after filling a cell.");
    });
    await step("planning", async () => {
      await page.click('[data-wp-select="planning"]');
      await page.waitForTimeout(200);
      await page.click("#btnAddRisk");
      await page.click("#btnAddWalkthrough");
      await page.locator("#wpDetailBody").evaluate((el) => { el.scrollTop = 1200; });
      await shot("planning lower");
      await page.locator("#wpDetailBody").evaluate((el) => { el.scrollTop = el.scrollHeight; });
      await shot("planning risks");
    });
    await step("typed planning survives a reload", async () => {
      await page.fill("#profMandate", "Companies Act statutory audit");
      await page.reload();
      await page.waitForSelector(".nav-tab");
      await nav("workpapers");
      await page.click('[data-wp-select="planning"]');
      await page.waitForFunction(() => document.getElementById("profMandate").value === "Companies Act statutory audit", null, { timeout: 8000 })
        .catch(() => { throw new Error("What was typed in planning was lost when the page reloaded."); });
    });
    await step("sample form", async () => {
      await nav("data");
      await page.click("#btnRunSample");
      await page.selectOption("#dataSampleSection", "750");
      await page.waitForSelector("[data-sample-account]");
    });
    await step("escape asks before losing what was chosen", async () => {
      let asked = "";
      page.once("dialog", (box) => { asked = box.message(); return box.accept(); });
      await page.keyboard.press("Escape");
      if (!/lose what you typed/.test(asked)) throw new Error("Escape closed a changed form without asking.");
      const open = await page.evaluate(() => !document.getElementById("modalBackdrop").classList.contains("hidden"));
      if (open) { await page.click("#mClose"); throw new Error("Escape did not close the dialog."); }
    });
    await step("findings", async () => { await nav("review"); await page.waitForTimeout(300); });
    await step("exception form", async () => {
      await page.click("#btnAddException");
      await page.fill("#exSource", "GL row 412");
      await page.fill("#exExp", "15 000 per invoice");
      await page.fill("#exAct", "17 250 recorded");
      await page.fill("#exVar", "2250");
      await shot("exception form filled");
      await page.click("#mSaveEx");
      await toast(/added/);
    });
    await step("journal form", async () => {
      await page.click("#btnAddJournal");
      await shot("journal form");
      const known = await page.$eval("#jnAccounts option[value^='6']", (el) => el.value);
      await page.selectOption("#jnDrStmt", "BS");
      await page.fill("#jnDr", known);
      if (await page.inputValue("#jnDrStmt") !== "PL") throw new Error(`${known} did not choose the income statement.`);
      await page.fill("#jnDesc", "To move the VAT out of the expense");
      await page.fill("#jnAmt", "2250");
      await page.fill("#jnDr", "1180 VAT input");
      await page.fill("#jnCr", "5300 Repairs");
      await page.click("#mSaveJnl");
      await toast(/saved/);
      await shot("findings full", { fullPage: true });
    });
    await step("save findings", () => save("save an exception and a journal"));
    await step("completion", async () => { await hub("completion"); await page.waitForTimeout(300); await shot("completion full", { fullPage: true }); });
    await step("sign-off", async () => { await hub("review"); await page.waitForTimeout(300); await shot("sign-off full", { fullPage: true }); });
    await step("record a check", async () => { await page.locator('[data-review-action="check"]').first().click(); await page.waitForSelector("#reviewForm"); });
    await step("close check", () => page.click("#mClose"));
    await step("role switch", async () => { await page.click("#btnRoleSwitcher"); await page.waitForSelector("#roleSwitchForm"); });
    await step("close role", () => page.click("#mClose"));
    await step("monthly", async () => {
      await nav("data"); await hub("monthly");
      if (await page.locator("#ledgerMonths tbody tr").count() !== 12) throw new Error("The ledger is not shown for twelve months.");
      await shot("month by month");
      await page.selectOption("#monthlyAccount", { index: 3 });
      await page.waitForSelector(".monthly-bar");
      await shot("one account by month");
    });
    await step("settings", async () => { await nav("settings"); await page.waitForTimeout(300); await shot("settings full", { fullPage: true }); });
    await step("setup wizard", async () => { await nav("workpapers"); await page.click('[data-wp-action="wizard"]'); await page.waitForTimeout(300); });
    await step("group planning", async () => { await nav("workpapers"); await page.click('[data-wp-action="groups"]'); await page.waitForTimeout(300); });
    await step("team and allocation", async () => { await nav("workpapers"); await page.click('[data-wp-select="allocation"]'); await page.waitForTimeout(300); });
    await step("home after work", async () => { await nav("home"); await page.waitForTimeout(1500); });
    await step("export a working paper", async () => {
      await nav("workpapers");
      await page.click('[data-wp-select="750"]');
      await time("export a working paper", async () => { await page.click("#wpDetailExport"); await toast(/is saved in/); });
    });
    await step("small window", async () => { await page.setViewportSize({ width: 1024, height: 700 }); await page.waitForTimeout(300); });
  } finally {
    await ui.close();
    await app.stop();
  }
  return ui.run;
}
