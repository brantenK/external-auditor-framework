// A client with real figures and part of the work done, looked at on every main screen: in light and dark colours and
// on a narrow window. It checks that all text is readable and nothing falls outside the window.
import fs from "node:fs";
import path from "node:path";

import { ROOT, openBrowser, startApp } from "../harness.mjs";
import { PDF, screens } from "../small-client.mjs";

const FULL = path.join(ROOT, "examples", "apex-widgets-full-fy2026");
const csv = (name) => fs.readFileSync(path.join(FULL, name), "utf8");

export default async function worked() {
  const app = await startApp();
  const ui = await openBrowser("worked");
  const { page, step, shot } = ui;
  const { workbook, nav, hub, saved, role, start, bringIn, toast, quiet } = screens(ui, app);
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
      if (!await page.inputValue("#reviewApprovalSource")) await page.fill("#reviewApprovalSource", `Signed memo of ${new Date().toISOString().slice(0, 10)}`);
      await page.click("#reviewForm [type=submit]");
      await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"), null, { timeout: 30000 });
      await saved();
    });
    await page.waitForTimeout(4500);
    // Every piece of text has to stand out from what is behind it, in light and in dark colours.
    const readable = async () => {
      const faint = await page.evaluate(() => {
        const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const rgb = (colour) => { paint.clearRect(0, 0, 1, 1); paint.fillStyle = colour; paint.fillRect(0, 0, 1, 1); const d = paint.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
        const light = (c) => { const v = c.slice(0, 3).map((x) => { const n = x / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
        const behind = (el) => { for (let at = el; at; at = at.parentElement) { const c = rgb(getComputedStyle(at).backgroundColor); if (c[3] > 0.95) return c; } return [255, 255, 255, 1]; };
        const found = new Set();
        const walk = document.createTreeWalker(document.querySelector("#app"), NodeFilter.SHOW_TEXT);
        while (walk.nextNode()) {
          const el = walk.currentNode.parentElement;
          if (!walk.currentNode.textContent.trim() || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || el.closest("[disabled], option, script, style") || !el.getClientRects().length) continue;
          const [a, b] = [light(rgb(getComputedStyle(el).color)), light(behind(el))].sort((x, y) => y - x);
          const ratio = (a + 0.05) / (b + 0.05);
          if (ratio < 4.5) found.add(`${el.className || el.tagName} "${walk.currentNode.textContent.trim().slice(0, 30)}" ${ratio.toFixed(1)}`);
        }
        return [...found].slice(0, 12);
      });
      if (faint.length) throw new Error(`Text too faint to read: ${faint.join("; ")}`);
    };
    // Nothing may stick out of the window sideways.
    const fits = async () => {
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 1) throw new Error(`The page is ${over} pixels wider than the window.`);
    };
    const paper = async (code, sheet) => { await nav("workpapers"); if (await page.locator('[data-paper-view="form"][aria-pressed="false"]').count()) await page.click('[data-paper-view="form"]'); await page.click(`[data-wp-select="${code}"]`); await page.click(`[data-wp-sheet="${sheet}"]`); await page.waitForSelector(`[data-wp-sheet="${sheet}"][aria-selected="true"]`); };
    const places = [
      ["home", () => nav("home")],
      ["lead sheet", () => paper("750", "lead")],
      ["work to do", () => paper("750", "procedures")],
      ["analytical review", () => paper("750", "analytical")],
      ["class schedules", () => paper("750", "schedules")],
      ["sales by month", () => paper("700", "sales_analysis")],
      ["planning", async () => { await nav("workpapers"); await page.click('[data-wp-select="planning"]'); }],
      ["team", () => page.click('[data-wp-select="allocation"]')],
      ["findings", async () => { await nav("review"); await hub("exceptions"); }],
      ["completion", () => hub("completion")],
      ["sign-off", () => hub("review")],
      ["client records", () => nav("data")],
      ["months", () => hub("monthly")],
      ["settings", () => nav("settings")],
      ["workbook", async () => { await nav("workpapers"); await workbook("750", "Lead sheet"); }],
    ];
    for (const [name, go] of places) await step(name, async () => { await go(); await page.waitForTimeout(400); await readable(); await fits(); });
    await step("bring in a corrected trial balance", async () => {
      await nav("data"); await hub("data").catch(() => {});
      await page.click('[data-import-kind="tb"]');
      await page.setInputFiles("#impFile", { name: "Trial balance December final.csv", mimeType: "text/csv", buffer: Buffer.from(csv("trial-balance.csv").replace("Main Operating Account", "Main Account")) });
      await page.click("#impReplace");
      await page.waitForFunction(() => !document.getElementById("impSubmit").disabled);
      await page.fill("#impReplaceReason", "Client sent the final version");
      await shot("import a corrected trial balance");
      page.once("dialog", (box) => box.accept());
      await page.click("#mClose");
    });
    await page.emulateMedia({ colorScheme: "dark" });
    for (const [name, go] of places) await step(`dark ${name}`, async () => { await go(); await page.waitForTimeout(300); await readable(); });
    await page.emulateMedia({ colorScheme: "light" });
    await page.setViewportSize({ width: 1024, height: 700 });
    for (const [name, go] of places) await step(`narrow ${name}`, async () => { await go(); await page.waitForTimeout(300); await fits(); });
  } finally {
    await ui.close(); await app.stop();
  }
  return ui.run;
}
