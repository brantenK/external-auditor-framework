// A fictional client small enough to audit from start to finish, and the moves every flow makes on the screens.
export const TB = `accountCode,accountName,debit,credit
1000,Cash at Bank - Current Account,60000.00,0
3000,Share Capital,0,10000.00
4000,Revenue - Consulting Fees,0,100000.00
5300,Repairs and Maintenance,50000.00,0
`;
export const GL = `date,reference,accountCode,accountName,description,debit,credit
2026-01-01,JE-001,1000,Cash at Bank - Current Account,Capital paid in,10000.00,0
2026-01-01,JE-001,3000,Share Capital,Capital paid in,0,10000.00
2026-03-15,INV-001,1000,Cash at Bank - Current Account,Fees received,40000.00,0
2026-03-15,INV-001,4000,Revenue - Consulting Fees,Consulting March,0,40000.00
2026-08-20,INV-002,1000,Cash at Bank - Current Account,Fees received,60000.00,0
2026-08-20,INV-002,4000,Revenue - Consulting Fees,Consulting August,0,60000.00
2026-05-10,PV-010,5300,Repairs and Maintenance,Roof repairs,30000.00,0
2026-05-10,PV-010,1000,Cash at Bank - Current Account,Roof repairs,0,30000.00
2026-11-02,PV-021,5300,Repairs and Maintenance,Paint,20000.00,0
2026-11-02,PV-021,1000,Cash at Bank - Current Account,Paint,0,20000.00
`;
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
export const file = (name, text, mimeType = "text/csv") => ({ name, mimeType, buffer: Buffer.from(text) });

export function screens(ui, app) {
  const { page } = ui;
  const nav = (group) => page.click(`.nav-tab[data-group="${group}"]`);
  const hub = (tab) => page.click(`#hubBar [data-tab="${tab}"]`);
  const text = (sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());
  const toast = (re) => page.waitForFunction((src) => new RegExp(src, "i").test(document.getElementById("toast").textContent), re.source, { timeout: 60000 });
  const quiet = () => page.evaluate(() => { document.getElementById("toast").textContent = ""; });
  const saved = async () => {
    await page.evaluate(() => document.activeElement.blur());
    await page.waitForFunction(() => document.getElementById("syncText").textContent === "All changes saved", null, { timeout: 45000 })
      .catch(async () => { throw new Error(`Not saved: ${await text("#syncText")}. ${await text("#saveProblem")}`); });
  };
  const role = async (name, who) => {
    await page.click("#btnRoleSwitcher");
    await page.click(`[data-choose-role="${name}"]`);
    await page.fill("#rsActor", who);
    await page.fill("#rsApprovalSource", name === "preparer" ? "" : `Signed memo by ${who}`);
    await page.click("#roleSwitchForm [type=submit]");
    await page.waitForFunction(() => document.getElementById("modalBackdrop").classList.contains("hidden"));
  };
  const start = async (name, country = "", yearEnd = "2026-12-31") => {
    await page.goto(app.url);
    await page.click("#btnWelcomeNew");
    await page.fill("#ncName", name);
    if (country) await page.selectOption("#ncCountry", country);
    else await page.selectOption("#ncCurrency", "ZAR");
    await page.fill("#ncYe", yearEnd);
    await page.fill("#ncFy", yearEnd.slice(0, 4));
    await page.click("#mCreateAndFolder");
    await toast(/is ready/);
  };
  const bringIn = async (tb, gl, wait = 60000) => {
    await nav("data");
    for (const [kind, name, rows] of [["tb", "Trial balance.csv", tb], ["gl", "Ledger.csv", gl]]) {
      await page.click(`[data-import-kind="${kind}"]`);
      await page.setInputFiles("#impFile", file(name, rows));
      await page.waitForFunction(() => !document.getElementById("impSubmit").disabled, null, { timeout: wait });
      await quiet();
      await page.click("#impSubmit");
      await toast(/brought in/);
    }
    await toast(/They all agree/);
  };
  // The working paper as a workbook: opened, and with nothing still on its way.
  const workbook = async (code, sheet = "") => {
    if (!await page.locator(`[data-wp-select="${code}"]`).count()) await nav("workpapers");
    await page.waitForSelector("[data-wp-select]", { state: "attached" });
    if (!await page.locator(`.wp-index-item.is-selected[data-wp-select="${code}"]`).count()) {
      if (await page.locator('[data-paper-view="index"][aria-expanded="false"]').count()) await page.click('[data-paper-view="index"]');
      await page.click(`[data-wp-select="${code}"]`);
    }
    if (await page.locator('[data-paper-view="sheet"][aria-pressed="false"]').count()) await page.click('[data-paper-view="sheet"]');
    await page.waitForSelector(".wb-cells .wb-cell", { timeout: 30000 });
    if (sheet) await page.locator(".wb-tab", { hasText: sheet }).first().click();
  };
  // Goes to a cell the way it is done in Excel, through the box with its name.
  const cell = async (name) => { await page.fill(".wb-name", name); await page.press(".wb-name", "Enter"); };
  return { nav, hub, workbook, cell, text, toast, quiet, saved, role, start, bringIn };
}
