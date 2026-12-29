// Every section of the library as a workbook: added to a file, opened, typed on and read back from the saved file.
import { openBrowser, startApp } from "../harness.mjs";
import { GL, TB, screens } from "../small-client.mjs";

export default async function sections() {
  const app = await startApp();
  const ui = await openBrowser("sections", { papers: "sheet" });
  const { page, step, shot } = ui;
  const { nav, saved, start, bringIn, workbook } = screens(ui, app);
  const cells = (words) => page.locator(".wb-cells .wb-cell", { hasText: words });
  try {
    await step("start a client", () => start("Drakensberg Holdings (Pty) Ltd", "za"));
    await step("bring in the figures", async () => { await bringIn(...[TB, GL].map((book) => book.replaceAll("5300,Repairs and Maintenance", "5000,Cost of Sales - Materials"))); await page.click("#tbFillLeadSheets"); await saved(); });
    await step("add every section", async () => {
      await workbook("720");
      await page.click("#wpDetailAreaLib");
      const areas = await page.$$eval("[data-lib-open], [data-lib-activate]", (els) => els.map((el) => el.dataset.libOpen || el.dataset.libActivate));
      await page.click("#mCancel");
      for (const area of areas) {
        await page.click("#wpDetailAreaLib");
        const extra = page.locator(`[data-lib-activate="${area}"]`);
        const dormant = await extra.count() > 0;
        await (dormant ? extra : page.locator(`[data-lib-open="${area}"]`)).click();
        if (dormant) { await page.fill("#dormantScopeNote", "Asked for by the group auditor"); await page.click("#btnConfirmActivateTemplate"); }
        await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
        await page.waitForSelector("#wpDetailAreaLib");
      }
      await saved();
    });
    const codes = await page.$$eval(".wp-index-section", (els) => els.map((el) => el.dataset.wpSelect));
    await step("the library is all there", async () => { if (codes.length < 29 || !codes.includes("720")) throw new Error(`Only ${codes.length} sections: ${codes.join(", ")}.`); });
    for (const code of codes) {
      await step(`section ${code}`, async () => {
        await workbook(code);
        await page.waitForFunction((want) => document.querySelector(".wb-tab")?.dataset.sheet.startsWith(`${want} `), code, { timeout: 20000 });
        const typed = [];
        for (const tab of await page.$$eval(".wb-tab", (els) => els.map((el) => el.dataset.sheet))) {
          await page.click(`.wb-tab[data-sheet="${tab}"]`);
          const all = await page.$$eval(".wb-cells .wb-cell", (els) => els.map((el) => el.textContent));
          const wrong = all.find((words) => /^#(VALUE|NAME|DIV)/.test(words)) || all.find((words) => /undefined|\[object|NaN/.test(words));
          if (wrong) throw new Error(`${tab} shows ${wrong}.`);
          // One empty line on each sheet that has any, wherever it takes words.
          const open = page.locator(".wb-cells .is-spare .wb-cell.is-typed");
          for (let at = 0; at < Math.min(await open.count(), 6); at += 1) {
            if ((await open.nth(at).textContent()).trim()) continue;
            await open.nth(at).click();
            const words = `Typed on ${tab}`;
            await page.keyboard.type(words);
            await page.keyboard.press("Enter");
            if (await page.locator(".wb-editor").count()) { await page.keyboard.press("Escape"); continue; }
            typed.push([tab, words]);
            break;
          }
        }
        await page.click(`.wb-tab[data-sheet^="${code} "]`);
        await saved();
        // The sheets below are made again from what was saved.
        await page.click('[data-paper-view="form"]');
        await page.reload();
        await page.waitForSelector(".file-home, .home-stages, .wp-index-section", { state: "attached" });
        await workbook(code);
        await page.waitForFunction((want) => document.querySelector(".wb-tab")?.dataset.sheet.startsWith(`${want} `), code, { timeout: 20000 });
        for (const [tab, words] of typed) {
          await page.click(`.wb-tab[data-sheet^="${tab.slice(0, 12)}"]`);
          if (!await cells(words).count()) throw new Error(`What was typed on ${tab} is gone.`);
        }
        const second = page.locator(".wb-tab").nth(1);
        await second.click();
        await shot(`${code} ${await second.getAttribute("data-sheet")}`);
        await page.click(`.wb-tab[data-sheet^="${code} "]`);
      });
    }
  } finally {
    await ui.close();
    await app.stop();
  }
  return ui.run;
}
