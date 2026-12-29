// Planning, completion, review checks and signatures: the parts of a file that every flow which signs one has to fill in.
import { screens } from "./small-client.mjs";

export function wholeFile(ui, app) {
  const { page, shot, time } = ui;
  const { nav, hub, text, toast, saved, role } = screens(ui, app);
  // Fields can be redrawn while the form is filled in, so find each one again.
  const each = async (sel, fn) => { for (let i = 0, n = await page.locator(sel).count(); i < n; i += 1) await fn(page.locator(sel).nth(i)); };
  const left = async () => {
    await nav("review"); await hub("review");
    await page.waitForSelector(".signoff-steps");
    await page.waitForTimeout(400);
    return page.$$eval(".gap li", (els) => els.map((el) => el.textContent.replace(/\s+/g, " ").trim()));
  };
  const plan = async (evidence = "Client documents", year = 2026) => {
    await nav("workpapers");
    await page.click('[data-wp-select="planning"]');
    await each("[data-ac-status]", (el) => el.selectOption("Done"));
    await each("[data-ac-note]", (el) => el.fill(`Engagement letter of 5 January ${year}`));
    for (const [id, value] of [["profEngagementType", "Statutory audit"], ["profMandate", "Companies Act"], ["profTeam", "Sipho prepares, Lerato reviews, Thandi signs"], ["profTimetable", `January to March ${year + 1}`], ["profApproval", evidence]]) await page.fill(`#${id}`, value);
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
  };
  const complete = async (total, evidence = "Client documents", year = 2026) => {
    await nav("review"); await hub("completion");
    await each("[data-rep-status]", (el) => el.selectOption("Obtained"));
    await each("[data-rep-ref]", (el) => el.fill(`Representation letter, 1 March ${year + 1}`));
    await page.fill("#afsAdjustedTbTotal", String(total)); await page.fill("#afsStatementTotal", String(total)); await page.fill("#afsNotesTotal", String(total));
    await page.check("#afsComparativesAgreed"); await page.check("#afsCashFlowAgreed");
    await page.selectOption("#faConclusion", "Consistent with audit evidence");
    await page.selectOption("#gcConclusion", "No material uncertainty");
    await page.fill("#gcPeriod", `${year + 2}-03-31`); await page.fill("#gcEvidence", evidence);
    await page.fill("#repAfsDate", `${year + 1}-03-01`);
    await each("[data-afs]", (el) => el.check());
    await page.selectOption("#repOpinion", "Unmodified");
    await page.fill("#repOpinionBasis", "Sufficient evidence, no material misstatement");
    await page.fill("#repOpinionBy", "Thandi Partner"); await page.fill("#repOpinionDate", `${year + 1}-03-05`);
    await saved();
    await shot("completion filled full", { fullPage: true });
  };
  const checks = async () => {
    await left();
    await time("check totals and names", async () => { await page.click("#btnRunChecks"); await toast(/Both checks passed/); });
  };
  const sign = async (action) => {
    await page.click(`[data-review-action="${action}"]`);
    await page.fill("#reviewReference", "Read the whole file");
    if (!await page.inputValue("#reviewApprovalSource")) await page.fill("#reviewApprovalSource", `Signed memo of ${new Date().toISOString().slice(0, 10)}`);
    await page.click("#reviewForm [type=submit]");
    await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"), null, { timeout: 30000 })
      .catch(async () => { throw new Error(await text("#modalCard")); });
  };
  const recordChecks = async () => {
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
  };
  return { each, left, plan, complete, checks, sign, recordChecks };
}
