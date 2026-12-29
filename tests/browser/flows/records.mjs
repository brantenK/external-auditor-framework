// The records and letters that surround the figures: controls, providers, weaknesses, irregularities and drafts.
import { openBrowser, startApp } from "../harness.mjs";
import { screens } from "../small-client.mjs";

export default async function records() {
  const app = await startApp();
  const ui = await openBrowser("records");
  const { page, step, shot } = ui;
  const { nav, hub, toast, quiet, saved, start } = screens(ui, app);
  const rec = (path) => page.locator(`[data-rec="${path}"]`);
  try {
    await step("start a South African client", async () => {
      await start("Umhlanga Trading (Pty) Ltd", "za");
      await nav("settings");
      if (await page.inputValue("#engCountry") !== "za") throw new Error("The country was not kept.");
    });
    await step("rely on a control and test it", async () => {
      await nav("workpapers");
      await page.click('[data-wp-select="planning"]');
      await page.click("#btnAddWalkthrough");
      await page.fill('[data-wt-field="controlObjective"]', "No payment leaves without two approvals");
      await page.selectOption('[data-wt-field="designImplemented"]', "Effective");
      await page.selectOption('[data-wt-field="relianceDecision"]', "Reliance");
      await rec("walkthroughs.0.testPerformed").fill("Reperformed the two approvals on 25 payments");
      await rec("walkthroughs.0.sampleSize").fill("25");
      await rec("walkthroughs.0.testResult").selectOption("Worked as designed");
      await page.click('[data-rec-add="walkthroughs.0.itemsTested"]');
      await rec("walkthroughs.0.itemsTested.0.ref").fill("PV-010");
      await saved();
      await page.locator("#controlTestsCard").scrollIntoViewIfNeeded();
      await shot("test of a control");
    });
    await step("record a service organisation", async () => {
      await page.click('[data-rec-add="serviceOrganisations"]');
      await rec("serviceOrganisations.0.name").fill("Coastal Payroll Bureau");
      await rec("serviceOrganisations.0.service").fill("Monthly payroll");
      await saved();
      await page.locator("#serviceOrganisationsCard").scrollIntoViewIfNeeded();
    });
    await step("letter details", async () => {
      await rec("letterDetails.governanceBody").fill("Directors");
      await saved();
      await page.locator("#letterDetailsCard").scrollIntoViewIfNeeded();
    });
    await step("add an estimate and a later event", async () => {
      await nav("review"); await hub("completion");
      await page.click("#btnAddEstimate");
      await page.fill('[data-est-field="item"]', "Expected credit losses");
      await page.click("#btnAddEvent");
      await page.fill('[data-ev-field="event"]', "A customer went into liquidation in February");
      await saved();
      await page.locator("#btnAddEstimate").scrollIntoViewIfNeeded();
      await shot("estimates and events");
    });
    await step("record a control weakness", async () => {
      await page.click('[data-rec-add="controlDeficiencies"]');
      await rec("controlDeficiencies.0.title").fill("One person can pay suppliers alone");
      await saved();
      await page.locator("#controlDeficienciesCard").scrollIntoViewIfNeeded();
    });
    await step("record a reportable irregularity and its dates", async () => {
      await page.click('[data-rec-add="reportableIrregularities.items"]');
      await rec("reportableIrregularities.items.0.title").fill("Tax deducted but not paid over");
      await rec("reportableIrregularities.items.0.decision").selectOption("Reportable");
      await rec("reportableIrregularities.items.0.firstReportDate").fill("2027-02-01");
      await page.keyboard.press("Tab");
      await page.waitForFunction(() => /2027-03-03/.test(document.getElementById("irregularitiesCard").textContent));
      await saved();
      await page.locator("#irregularitiesCard").scrollIntoViewIfNeeded();
      await shot("completion full", { fullPage: true });
    });
    await step("draft every letter and open one", async () => {
      const letters = await page.$$eval("#lettersCard [data-letter]", (els) => els.map((el) => el.dataset.letter));
      if (letters.length < 5) throw new Error(`Only ${letters.length} letters are offered.`);
      for (const letter of letters) {
        await quiet();
        await page.click(`#lettersCard [data-letter="${letter}"]`);
        await toast(/is saved in .* draft/);
      }
      await shot("letter saved");
      const [download] = await Promise.all([page.waitForEvent("download"), page.click("#toast a")]);
      if (!/\.docx$/.test(download.suggestedFilename())) throw new Error(`Opened ${download.suggestedFilename()} instead of a letter.`);
      if (await download.failure()) throw new Error(await download.failure());
    });
    await step("save the planning and completion papers", async () => {
      await quiet();
      await page.click("[data-file-papers]");
      await toast(/is saved in/);
    });
    await step("the parts of the page show what is left", async () => {
      if (!await page.locator(".page-index-count").count()) throw new Error("Nothing is marked as left on completion.");
    });
  } finally {
    await ui.close();
    await app.stop();
  }
  return ui.run;
}
