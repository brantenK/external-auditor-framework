// One small client from an empty app to a sealed file and next year's draft, using only the screens.
import { openBrowser, startApp } from "../harness.mjs";
import { GL, PDF, TB, file, screens } from "../small-client.mjs";

export default async function signoff() {
  const app = await startApp();
  const ui = await openBrowser("signoff");
  const { page, step, shot, time, expect } = ui;
  const { nav, hub, text, toast, quiet, saved, role, start, bringIn } = screens(ui, app);
  // Fields can be redrawn while the form is filled in, so find each one again.
  const each = async (sel, fn) => { for (let i = 0, n = await page.locator(sel).count(); i < n; i += 1) await fn(page.locator(sel).nth(i)); };
  const left = async () => {
    await nav("review"); await hub("review");
    await page.waitForSelector(".signoff-steps");
    await page.waitForTimeout(400);
    return page.$$eval(".gap li", (els) => els.map((el) => el.textContent.replace(/\s+/g, " ").trim()));
  };
  try {
    await step("start a small client", () => start("Protea Advisory Ltd"));
    await step("home for a new client", () => shot("home for a new client full", { fullPage: true }));
    await step("bring in the figures", () => bringIn(TB, GL));
    await step("fill the lead sheets", async () => { await page.click("#tbFillLeadSheets"); await saved(); });
    await step("add a document as evidence", async () => {
      await page.setInputFiles("#evidenceFileInput", { name: "Client documents.pdf", mimeType: "application/pdf", buffer: PDF });
      await toast(/1 document added/);
    });
    await step("sign-off before any work", async () => {
      const gaps = await left();
      if (gaps.length < 8) throw new Error(`Only ${gaps.length} things are listed as left.`);
      await shot("sign-off before any work full", { fullPage: true });
    });
    await step("confirm materiality as partner", async () => {
      await role("partner", "Thandi Partner");
      await nav("settings");
      await page.fill("#matOm", "5000"); await page.fill("#matPm", "3500"); await page.fill("#matCt", "250");
      await page.click("#btnSaveEngagement");
      await saved();
      await role("preparer", "Sipho Preparer");
    });
    await step("choose a sample from the ledger", async () => {
      await nav("data");
      await page.click("#btnRunSample");
      await page.selectOption("#dataSampleSection", "750");
      await page.selectOption("#dataSampleMethod", "full_population");
      if (!/2 items to choose from/.test(await text("#dataSampleCount"))) throw new Error(await text("#dataSampleCount"));
      await shot("sample from the ledger");
      await page.click("#dataSampleSubmit");
      await toast(/chosen for/);
    });
    await step("the client corrects the trial balance and the ledger", async () => {
      const replace = async (kind, name, rows) => {
        await nav("data");
        await page.click(`[data-import-kind="${kind}"]`);
        await page.setInputFiles("#impFile", file(name, rows));
        await page.click("#impReplace");
        await page.waitForFunction(() => !document.getElementById("impSubmit").disabled);
        await page.fill("#impReplaceReason", "The client corrected it");
        await quiet();
        await page.click("#impSubmit");
        await toast(/brought in/);
      };
      const moved = TB.replace("50000.00,0", "51000.00,0").replace("0,100000.00", "0,101000.00");
      await replace("tb", "Trial balance corrected.csv", moved);
      if (!/2 accounts on the lead sheets still show/.test(await text("#replacedTb"))) throw new Error(await text("#replacedTb"));
      await shot("a replaced trial balance");
      if (!(await left()).some((item) => /client replaced the trial balance/.test(item))) throw new Error("Sign-off does not mention the replaced trial balance.");
      await nav("data"); await page.click("#btnUpdateLeadSheets"); await saved();
      if (await page.locator("#replacedTb").count()) throw new Error("The notice stays after the lead sheets were updated.");
      await replace("tb", "Trial balance final.csv", TB.replace("Repairs and Maintenance", "Repairs"));
      await page.click("#btnUpdateLeadSheets"); await saved();
      await replace("gl", "Ledger corrected.csv", GL.replace("Paint,20000", "Paint and labour,20000"));
      if (!/came from the earlier one/.test(await text("#replacedGl"))) throw new Error(await text("#replacedGl"));
      await page.click("#btnRunSample");
      await page.selectOption("#dataSampleSection", "750");
      await page.selectOption("#dataSampleMethod", "full_population");
      await page.fill("#dataSampleReplacement", "The ledger was replaced");
      await quiet();
      await page.click("#dataSampleSubmit");
      await toast(/chosen for/);
      await page.waitForFunction(() => !document.getElementById("replacedGl"));
    });
    await step("plan the audit", async () => {
      await nav("workpapers");
      await page.click('[data-wp-select="planning"]');
      await each("[data-ac-status]", (el) => el.selectOption("Done"));
      await each("[data-ac-note]", (el) => el.fill("Engagement letter of 5 January 2026"));
      for (const [id, value] of [["profEngagementType", "Statutory audit"], ["profMandate", "Companies Act"], ["profTeam", "Sipho prepares, Lerato reviews, Thandi signs"], ["profTimetable", "January to March 2027"], ["profApproval", "Client documents"]]) await page.fill(`#${id}`, value);
      await page.selectOption("#profContinuance", { index: 1 });
      await page.selectOption("#indConfirmed", { label: "Independent — no threats" });
      await page.fill("#indSafeguards", "Declarations signed by all three team members");
      await page.click("#btnAddRisk");
      const risk = (field) => page.locator(`[data-risk="0"][data-risk-field="${field}"]`);
      await risk("section").selectOption("700");
      await risk("description").fill("Revenue recorded before the work is done");
      await risk("response").fill("Agree every invoice to signed timesheets");
      await saved();
      await shot("planning filled full", { fullPage: true });
    });
    let papers = [];
    await step("finish the work on every paper", async () => {
      papers = await page.$$eval(".wp-index-section", (els) => els.map((el) => el.dataset.wpSelect));
      for (const code of papers) {
        await page.click(`[data-wp-select="${code}"]`);
        await page.click('[data-wp-sheet="procedures"]');
        await page.waitForSelector(".proc-list");
        const rows = await page.locator("[data-proc]").count();
        for (let i = 0; i < rows; i += 1) {
          const row = page.locator(`[data-proc="${i}"]`);
          if (await row.locator("[data-proc-status]").inputValue() === "N/A") continue;
          await row.locator('[data-proc-field="result"]').fill("Agreed to the documents without exception");
          await row.locator('[data-proc-field="evidenceRef"]').fill("Client documents");
          await row.locator("[data-proc-status]").selectOption("Tested");
        }
        for (const id of await page.$$eval("#sampleTestsCard tr[data-sample-id]:not(.sample-more)", (els) => els.map((el) => el.dataset.sampleId))) {
          const row = page.locator(`#sampleTestsCard tr[data-sample-id="${id}"]:not(.sample-more)`);
          await row.locator('[data-sample-field="evidenceRef"]').fill("Client documents");
          await row.locator('[data-sample-field="result"]').selectOption("Verified");
        }
        await page.fill("#wpSectionConclusion", "The balance is fairly stated");
        await saved();
        await shot(`work done ${code}`);
      }
    });
    await step("evidence is asked for before work counts as tested", async () => {
      const row = page.locator('[data-proc="0"]');
      await row.locator('[data-proc-field="evidenceRef"]').fill("");
      await page.keyboard.press("Tab");
      await page.waitForSelector('[data-proc="0"] .proc-note.is-waiting');
      await shot("work waiting for evidence");
      await page.locator('[data-proc="0"] [data-proc-file]').setInputFiles({ name: "Board minute.pdf", mimeType: "application/pdf", buffer: PDF });
      await toast(/is on file as/);
      await saved();
      if (await row.locator("[data-proc-status]").inputValue() !== "Tested") throw new Error("Adding the evidence did not finish the procedure.");
    });
    await step("complete the audit", async () => {
      await nav("review"); await hub("completion");
      await each("[data-rep-status]", (el) => el.selectOption("Obtained"));
      await each("[data-rep-ref]", (el) => el.fill("Representation letter, 1 March 2027"));
      await page.fill("#afsAdjustedTbTotal", "110000"); await page.fill("#afsStatementTotal", "110000"); await page.fill("#afsNotesTotal", "110000");
      await page.check("#afsComparativesAgreed"); await page.check("#afsCashFlowAgreed");
      await page.selectOption("#faConclusion", "Consistent with audit evidence");
      await page.selectOption("#gcConclusion", "No material uncertainty");
      await page.fill("#gcPeriod", "2028-03-31"); await page.fill("#gcEvidence", "Client documents");
      await page.fill("#repAfsDate", "2027-03-01");
      await each("[data-afs]", (el) => el.check());
      await page.selectOption("#repOpinion", "Unmodified");
      await page.fill("#repOpinionBasis", "Sufficient evidence, no material misstatement");
      await page.fill("#repOpinionBy", "Thandi Partner"); await page.fill("#repOpinionDate", "2027-03-05");
      await saved();
      await shot("completion filled full", { fullPage: true });
    });
    await step("check totals and names", async () => {
      await left();
      await time("check totals and names", async () => { await page.click("#btnRunChecks"); await toast(/Both checks passed/); });
    });
    const sign = async (action) => {
      await page.click(`[data-review-action="${action}"]`);
      await page.fill("#reviewReference", "Read the whole file");
      if (!await page.inputValue("#reviewApprovalSource")) await page.fill("#reviewApprovalSource", `Signed memo of ${new Date().toISOString().slice(0, 10)}`);
      await page.click("#reviewForm [type=submit]");
      await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"), null, { timeout: 30000 })
        .catch(async () => { throw new Error(await text("#modalCard")); });
    };
    await step("an approval dated in the future is refused", async () => {
      const allowed = expect(/422.*\/command/);
      await page.click('[data-review-action="prepared"]');
      await page.fill("#reviewReference", "Read the whole file");
      await page.fill("#reviewApprovalSource", `Signed memo of 2 March ${new Date().getFullYear() + 1}`);
      await page.click("#reviewForm [type=submit]");
      await page.waitForFunction(() => /has not happened yet/.test(document.body.innerText), null, { timeout: 20000 });
      await shot("a future approval is refused");
      if (await page.evaluate(() => document.getElementById("modalBackdrop").classList.contains("hidden"))) throw new Error("The form closed, so what was typed is gone");
      await page.click("#mCancel");
      await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"), null, { timeout: 5000 });
      allowed();
    });
    await step("submit for review", () => sign("prepared"));
    await step("record every review check", async () => {
      await role("reviewer", "Lerato Reviewer");
      const ids = await page.$$eval('[data-review-action="check"]', (els) => els.map((el) => el.dataset.reviewItem));
      for (const id of ids) {
        await page.click(`[data-review-action="check"][data-review-item="${id}"]`);
        const outcome = await page.$$eval("#reviewResult option", (els) => (els.some((el) => el.value === "N/A") ? "N/A" : "Passed"));
        await page.selectOption("#reviewResult", outcome);
        await page.fill("#reviewReference", outcome === "N/A" ? "Not linked to CaseWare" : "Looked at the working papers");
        await page.click("#reviewForm [type=submit]");
        await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"), null, { timeout: 20000 })
          .catch(async () => { throw new Error(`${id} was not recorded: ${await text("#modalCard")}`); });
      }
    });
    await step("home before sign-off", async () => { await nav("home"); await shot("home before sign-off full", { fullPage: true }); });
    await step("nothing is left to finish", async () => {
      const gaps = await left();
      if (gaps.length) throw new Error(`Still left: ${gaps.join(" | ")}`);
      await shot("ready to sign full", { fullPage: true });
    });
    await step("the preparer cannot approve their own work", async () => {
      await role("preparer", "Sipho Preparer");
      await page.click('[data-review-action="reviewed"]');
      if (!await page.isDisabled("#reviewForm [type=submit]")) throw new Error("A preparer could approve the review.");
      await shot("role needed");
      await page.click("#mClose");
      await role("reviewer", "Lerato Reviewer");
    });
    await step("senior review", () => sign("reviewed"));
    await step("partner sign-off", async () => { await role("partner", "Thandi Partner"); await sign("final"); });
    await step("seal the file", async () => {
      await time("seal the file", () => sign("seal"));
      await page.waitForSelector('[data-review-action="verify"]', { timeout: 30000 });
      await page.click('[data-review-action="verify"]');
      await toast(/intact/);
    });
    await step("read the sealed papers", async () => {
      await nav("workpapers");
      await page.waitForSelector(".reading-note");
      const room = await page.$eval("#mainContent", (el) => [el.scrollWidth - el.clientWidth, el.querySelector(".reading-note").offsetHeight, el.querySelector(".workpapers-layout").lastElementChild.offsetWidth]);
      if (room[0] > 1 || room[1] > 80 || room[2] < 600) throw new Error(`The sealed paper is squeezed: ${room.join(", ")}.`);
      await page.click(`[data-wp-select="${papers[0]}"]`);
      await page.click('[data-wp-sheet="procedures"]');
      const editable = await page.$$eval("#mainContent input:not(#wpIndexSearch), #mainContent select, #mainContent textarea",
        (els) => els.filter((el) => !el.disabled && !el.readOnly && el.offsetParent).map((el) => el.id || el.outerHTML.slice(0, 80)));
      if (editable.length) throw new Error(`A sealed paper can still be typed in: ${editable.slice(0, 3).join(" | ")}`);
    });
    await step("home of a sealed file", async () => {
      await nav("home");
      if (!/signed off and sealed/.test(await text(".home-next h2, .file-next h2"))) throw new Error(await text(".home-next"));
    });
    await step("start next year from the sealed file", async () => {
      await nav("settings");
      await page.click("#btnRollForward");
      await shot("roll forward form");
      await page.click("#mConfirmRollForward");
      await toast(/2027 file is ready, with 4 balances/);
      if (await page.locator("#engagementSwitcher option").count() !== 2) throw new Error("Both years should be listed.");
    });
    await step("next year's file", async () => { await nav("home"); await page.waitForTimeout(500); });
  } finally {
    await ui.close();
    await app.stop();
  }
  return ui.run;
}
