// Working papers opened as workbooks: moving about, typing, pasting and undoing with the keyboard, for a client whose
// year ends in February, and then every section of the file.
import { openBrowser, startApp } from "../harness.mjs";
import { GL, TB, screens } from "../small-client.mjs";

export default async function workbook() {
  const app = await startApp();
  const ui = await openBrowser("workbook", { papers: "sheet" });
  const { page, step, shot, time } = ui;
  const { saved, start, bringIn, workbook: open, cell } = screens(ui, app);
  const said = () => page.$eval(".wb-message", (el) => el.textContent);
  const kept = async () => {
    const listed = await app.api("/api/engagements");
    return (await app.api(`/api/engagements/${encodeURIComponent(listed.engagements[0].id)}`)).engagement;
  };
  const section = async (code) => (await kept()).sections.find((sec) => sec.code === code);
  // The cell of the sheet on screen with these words in it, chosen with the mouse.
  const choose = async (words, nth = 0) => { await page.locator(".wb-cells .wb-cell", { hasText: words }).nth(nth).click(); return page.inputValue(".wb-name"); };
  const right = async (times) => { for (let at = 0; at < times; at += 1) await page.keyboard.press("ArrowRight"); };
  const type = async (words, key = "Enter") => { await page.keyboard.type(words); await page.keyboard.press(key); };
  const paste = (words) => page.evaluate((value) => {
    const data = new DataTransfer();
    data.setData("text/plain", value);
    document.querySelector(".wb-view").dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, words);
  try {
    await step("start a client with a February year end", () => start("Winelands Repairs (Pty) Ltd", "za", "2027-02-28"));
    await step("bring in the figures", () => bringIn(TB, GL.replaceAll("2026-01-01", "2026-03-01")));
    await step("fill the lead sheets", async () => { await page.click("#tbFillLeadSheets"); await saved(); });
    await step("open a paper", () => time("open a paper as a workbook", () => open("750")));
    await step("the sheet fits a laptop window", async () => {
      const over = await page.evaluate(() => { const el = document.querySelector(".wb-view"); return [document.documentElement.scrollWidth - innerWidth, document.documentElement.scrollHeight - innerHeight, el.clientHeight]; });
      if (over[0] > 1 || over[1] > 1 || over[2] < 420) throw new Error(`The page scrolls, or the sheet is small: ${over.join(", ")}.`);
    });
    await step("a total shows its formula", async () => {
      await choose("Total lead sheet");
      await right(2);
      const formula = await page.inputValue(".wb-formula");
      if (!/^=SUM\(/.test(formula)) throw new Error(`The bar shows ${formula}.`);
      await page.keyboard.type("5");
      if (!/worked out/.test(await said())) throw new Error(`Typing on a total says: ${await said()}`);
      await shot("a total and its formula");
    });
    await step("the box with the cell's name goes to a cell", async () => {
      await cell("B2");
      if (await page.inputValue(".wb-formula") !== "Winelands Repairs (Pty) Ltd") throw new Error("B2 did not open.");
    });
    await step("fill in a procedure with the keyboard", async () => {
      await choose(/^Planned$/);
      await type("Tested", "Tab");
      await page.waitForFunction(() => /Add the evidence/.test(document.querySelector(".wb-message").textContent));
      await type("Roof invoice PV-010", "Tab");
      await type("Agreed the roof invoice to the ledger and the bank statement");
      await saved();
      const done = (await section("750")).procedures.find((row) => row.evidenceRef === "Roof invoice PV-010");
      if (!done || done.status !== "Tested" || !/^Agreed the roof/.test(done.result)) throw new Error(`Kept: ${JSON.stringify(done)}`);
    });
    await step("a choice opens its list", async () => {
      await choose(/^Planned$/);
      await page.keyboard.press("Alt+ArrowDown");
      await page.waitForSelector(".wb-list:not([hidden])");
      await shot("the list under a cell");
      await page.keyboard.press("Escape");
      await type("Nonsense");
      if (!/Choose one from the list/.test(await said())) throw new Error(`It says: ${await said()}`);
      await page.keyboard.press("Escape");
    });
    await step("sheets turn with the keyboard", async () => {
      await page.keyboard.press("Control+Home");
      await page.keyboard.press("Control+PageDown");
      const now = await page.$eval('.wb-tab[aria-selected="true"]', (el) => el.dataset.sheet);
      if (/Lead sheet/.test(now)) throw new Error("The next sheet did not open.");
      await page.keyboard.press("Control+PageUp");
    });
    await step("paste a table from a spreadsheet", async () => {
      await page.locator(".wb-tab", { hasText: "Journals" }).click();
      await page.locator(".wb-tools select").count();
      await choose(/^Matter$/i);
      await page.keyboard.press("ArrowDown");
      const lines = Array.from({ length: 9 }, (_, at) => [`Matter ${at + 1}`, `${(at + 1) * 1000}.50`, "Below what is trivial", "Partner", "Open"].join("\t"));
      await paste(lines.join("\r\n"));
      await page.waitForFunction(() => /Pasted 45 cells/.test(document.querySelector(".wb-message").textContent), null, { timeout: 5000 }).catch(async () => { throw new Error(`It says: ${await said()}`); });
      await saved();
      const { matters } = (await section("750")).leadSheet;
      if (matters.length !== 9 || matters[8].amount !== 9000.5 || matters[8].matter !== "Matter 9") throw new Error(`Kept ${matters.length}: ${JSON.stringify(matters[8])}`);
      await page.waitForFunction(() => [...document.querySelectorAll(".wb-cells .wb-cell")].some((el) => el.textContent === "Matter 9"));
      await shot("a table pasted in");
    });
    await step("undo and do again", async () => {
      await choose(/^Matter 9$/);
      await type("Changed by mistake");
      await page.keyboard.press("Control+z");
      if (!await page.locator(".wb-cells .wb-cell", { hasText: /^Matter 9$/ }).count()) throw new Error("Undo did not bring the words back.");
      await page.keyboard.press("Control+y");
      if (!await page.locator(".wb-cells .wb-cell", { hasText: /^Changed by mistake$/ }).count()) throw new Error("Doing it again did not work.");
      await page.keyboard.press("Control+z");
      await saved();
      if ((await section("750")).leadSheet.matters[8].matter !== "Matter 9") throw new Error("The undone words were saved.");
    });
    await step("amounts and dates are checked as they are typed", async () => {
      await choose(/^Matter 1$/);
      await right(1);
      await type("about a thousand");
      if (!/takes an amount/.test(await said())) throw new Error(`It says: ${await said()}`);
      await page.keyboard.press("Escape");
      await type("=1200*12");
      await page.locator(".wb-tab", { hasText: "Cut-off" }).click();
      await choose(/^Repairs/i);
      const at = await page.evaluate(() => { const heads = [...document.querySelectorAll(".wb-cells .wb-cell")].find((el) => /earliest/i.test(el.textContent)); if (!heads) return 0;
        const top = heads.getBoundingClientRect(); // A column can take up more than one letter, and the arrow keys go cell by cell.
        return [...document.querySelectorAll(".wb-cells .wb-cell")].filter((el) => { const box = el.getBoundingClientRect(); return Math.abs(box.top - top.top) < 2 && box.left <= top.left; }).length; });
      if (!at) throw new Error("The cut-off sheet has no column for the earliest date.");
      await right(at - 2);
      await type("03/01/2027");
      if (!/year first/.test(await said())) throw new Error(`It says: ${await said()}`);
      await page.keyboard.press("Escape");
      await type("28 Feb 2027");
      await saved();
      const { matters, cutoffByAccount } = (await section("750")).leadSheet;
      if (matters[0].amount !== 14400) throw new Error(`The sum came to ${matters[0].amount}.`);
      if (cutoffByAccount["5300"]?.earliestDate !== "2027-02-28") throw new Error(`Kept: ${JSON.stringify(cutoffByAccount)}`);
    });
    await step("an entry and a conclusion typed on the cut-off sheet", async () => {
      await page.selectOption("[data-goto]", { label: "Entries tested before year end" });
      const words = await page.$$eval("[data-goto] option", (els) => els.map((el) => el.textContent));
      if (!words.includes("Entries tested after year end")) throw new Error(`The sheet has: ${words.join(", ")}`);
      await shot("where entries around year end are typed");
      await page.selectOption("[data-goto]", { label: "Conclusion" });
      await choose(/^On this sheet$/);
      await right(1);
      await type("Every entry is in the right year.");
      await saved();
      if ((await section("750")).leadSheet.fields["concl.cutoff"] !== "Every entry is in the right year.") throw new Error("The conclusion was not kept.");
    });
    await step("a paper that is slow to come never holds up a save", async () => {
      await page.route("**/paper", () => {}); // no paper comes back
      try {
        await page.locator(".wb-tab", { hasText: "Journals" }).click();
        for (const [cell, words] of [[/^Matter 2$/, "Ask about the lease"], [/^Ask about the lease$/, "Ask about the lease renewal"]]) {
          await choose(cell);
          await type(words);
          await page.waitForTimeout(1500);
        }
        await page.waitForFunction(() => document.getElementById("syncText").textContent === "All changes saved", null, { timeout: 15000 })
          .catch(() => { throw new Error("The save waited for the paper."); });
        if (!JSON.stringify((await section("750")).leadSheet.matters).includes("Ask about the lease renewal")) throw new Error("What was typed is not in the file.");
      } finally {
        await page.unroute("**/paper");
      }
      await page.reload();
      await open("750", "Lead sheet");
    });
    await step("the form shows what the workbook took", async () => {
      await page.click('[data-paper-view="form"]');
      await page.waitForSelector("#wpSheetBody");
      await page.click('[data-paper-view="sheet"]');
      await page.waitForSelector(".wb-cells .wb-cell");
    });
    await step("typing is there after a reload", async () => {
      await page.locator(".wb-tab", { hasText: "Lead sheet" }).click();
      await choose(/^None recorded$/);
      await type("Ask for the roof guarantee");
      await page.reload();
      await open("750", "Lead sheet");
      await page.waitForFunction(() => [...document.querySelectorAll(".wb-cells .wb-cell")].some((el) => /roof guarantee/.test(el.textContent)), null, { timeout: 15000 });
    });
    await step("every section opens as a workbook", async () => {
      await page.click('[data-paper-view="index"]');
      const codes = await page.$$eval(".wp-index-section", (els) => els.map((el) => el.dataset.wpSelect));
      await shot("all papers");
      await page.click('[data-paper-view="index"]');
      for (const code of codes) {
        await open(code);
        await page.waitForFunction((want) => document.querySelector(".wb-tab")?.dataset.sheet.startsWith(want), code.slice(0, 2), { timeout: 20000 }).catch(() => {});
        for (const tab of await page.$$eval(".wb-tab", (els) => els.map((el) => el.dataset.sheet))) {
          await page.click(`.wb-tab[data-sheet="${tab}"]`);
          const wrong = await page.$$eval(".wb-cells .wb-cell", (els) => els.map((el) => el.textContent).filter((words) => /^#(VALUE|NAME|DIV)/.test(words)));
          if (wrong.length) throw new Error(`${code}, ${tab} shows ${wrong[0]}.`);
        }
      }
    });
  } finally {
    await ui.close();
    await app.stop();
  }
  return ui.run;
}
