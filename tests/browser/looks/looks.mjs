// Prototype only: the same fictional client in both proposed looks, photographed on the screens to compare.
import fs from "node:fs";
import path from "node:path";
import { ROOT, openBrowser, startApp } from "../harness.mjs";
import { PDF, screens } from "../small-client.mjs";

const FULL = path.join(ROOT, "examples", "apex-widgets-full-fy2026");
const csv = (name) => fs.readFileSync(path.join(FULL, name), "utf8");

async function photograph(look) {
  const app = await startApp();
  const ui = await openBrowser(`look-${look}`, { look });
  const { page, step, shot } = ui;
  const { nav, hub, saved, role, start, bringIn, toast, quiet } = screens(ui, app);
  try {
    await step("start", () => start("Apex Widgets Ltd"));
    await step("figures", () => bringIn(csv("trial-balance.csv"), csv("general-ledger.csv")));
    await step("last year", async () => {
      await page.click('[data-import-kind="py"]');
      await page.setInputFiles("#impFile", path.join(FULL, "prior-trial-balance.csv"));
      await page.waitForFunction(() => !document.getElementById("impSubmit").disabled);
      await quiet(); await page.click("#impSubmit"); await toast(/brought in/);
    });
    await step("lead sheets", async () => { await page.click("#tbFillLeadSheets"); await saved(); });
    await step("evidence", async () => { await page.setInputFiles("#evidenceFileInput", { name: "Client documents.pdf", mimeType: "application/pdf", buffer: PDF }); await toast(/1 document added/); });
    await step("materiality", async () => {
      await role("partner", "Thandi Partner");
      await nav("settings");
      await page.fill("#matOm", "250000"); await page.fill("#matPm", "175000"); await page.fill("#matCt", "12500");
      await page.click("#btnSaveEngagement"); await saved();
      await role("preparer", "Sipho Preparer");
    });
    await step("some work", async () => {
      await nav("workpapers");
      const papers = await page.$$eval(".wp-index-section", (els) => els.map((el) => el.dataset.wpSelect));
      for (const [at, code] of papers.entries()) {
        if (at > 8 && code !== "750") continue;
        await page.click(`[data-wp-select="${code}"]`);
        await page.click('[data-wp-sheet="procedures"]');
        await page.waitForSelector(".proc-list");
        const rows = await page.locator("[data-proc]").count();
        for (let i = 0; i < (at < 5 ? rows : 2); i += 1) {
          const row = page.locator(`[data-proc="${i}"]`);
          if (await row.locator("[data-proc-status]").inputValue() === "N/A") continue;
          await row.locator('[data-proc-field="result"]').fill("Agreed to the documents without exception");
          await row.locator('[data-proc-field="evidenceRef"]').fill("Client documents");
          await row.locator("[data-proc-status]").selectOption("Tested");
        }
        await saved();
      }
    });
    await step("submit for review", async () => {
      await nav("review"); await hub("review");
      await page.click('[data-review-action="prepared"]');
      await page.fill("#reviewReference", "Read the whole file");
      if (!await page.inputValue("#reviewApprovalSource")) await page.fill("#reviewApprovalSource", "Signed memo of 2 March 2027");
      await page.click("#reviewForm [type=submit]");
      await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"), null, { timeout: 30000 });
      await saved();
    });
    await page.evaluate(() => document.getElementById("toast").classList.remove("show", "visible"));
    await page.waitForTimeout(4500);
    await step("SCREEN home", async () => { await nav("home"); await page.waitForTimeout(500); });
    await step("SCREEN paper", async () => { await nav("workpapers"); await page.click('[data-wp-select="750"]'); await page.click('[data-wp-sheet="lead"]'); await page.waitForTimeout(300); });
    await step("work", async () => { await page.click('[data-wp-sheet="procedures"]'); await page.waitForTimeout(300); });
    await step("SCREEN sign-off", async () => { await nav("review"); await hub("review"); await page.waitForTimeout(500); });
    await shot("sign-off full", { fullPage: true });
    await step("SCREEN import", async () => {
      await nav("data");
      await page.click('[data-import-kind="tb"]');
      await page.setInputFiles("#impFile", { name: "Trial balance December final.csv", mimeType: "text/csv", buffer: Buffer.from(csv("trial-balance.csv").replace("Main Operating Account", "Main Account")) });
      await page.click("#impReplace");
      await page.waitForFunction(() => !document.getElementById("impSubmit").disabled);
      await page.fill("#impReplaceReason", "Client sent the final version");
    });
  } finally {
    await ui.close(); await app.stop();
  }
  return ui.run;
}

const runs = await Promise.all(["a", "b"].map(photograph));
process.exitCode = runs.some((run) => run.problems.length || run.steps.some((entry) => !entry.ok)) ? 1 : 0;
for (const run of runs) for (const problem of run.problems) console.log(`FAIL ${run.name}: ${problem}`);
