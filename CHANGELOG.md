# Changelog

All notable changes to External Auditor Framework are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.0.0] - 2026-12-30

A full audit now runs on screen, from an empty app to a sealed file, and every working paper opens and behaves like the Excel workbook it is saved as.

**Before you update**
- Once this version has saved a file, versions up to 1.2.0 can't open it. Keep a copy of your data folder first, and update every computer that shares a client folder together.
- Coming from 1.2.0 or older, copy your `data` folder into the new folder. See "Update to a newer version" in the README.
- It has been tested with made-up clients on Windows, macOS and Linux. Try it on a file you have already finished before you rely on it.

### Added (working papers)
- **A working paper opens as a workbook:** the paper on screen is the workbook it is saved as, with column letters, row numbers, sheet tabs with the same names and order, a formula bar and the paper's own heading on every sheet. Type in a cell, move with the arrow keys, Tab and Enter, copy and paste to and from Excel, fill down, undo, and widen a column. A total shows its formula, and a reference to another sheet opens it. A cell with a pale blue edge can be typed in. Any other cell says where its figure comes from. Lines marked + are for new entries, and the Excel file leaves them out while they are empty.
- **The forms are still there:** choose Form beside Workbook at the top of a paper. The choice is remembered.

- **Cut-off shows every entry tested:** the cut-off sheet for expenses lists each ledger entry and invoice on both sides of the year end, with its dates, document, evidence and result, under the table by account. "Bring in year-end entries" lists them from the ledger. A line you corrected is not listed a second time.
- **A conclusion on every sheet:** the sheets for expenses, revenue and cost of sales can each hold their own conclusion, and the lead sheet shows it.
- **The Procedures & risk sheet is filled:** it shows the risks the section answers and links each procedure to the sheet where it was done.

- **Every test on a sale has its name:** the sales invoice and credit note sheets of revenue showed the tests as 6a to 8i and a to e. They now say what is tested, such as "Delivery note or proof of service signed", with columns for the delivery note, the order, the invoice credited, the reason and the difference. An answer kept under an old number still shows, as "Audit programme 6a".
- **Months from the ledger:** "Bring in the months from the ledger" fills the sales analysis and the gross profit analysis. A month you typed stays as it is.
- **Revenue cut-off:** "Bring in year-end entries" lists the invoices and credit notes around year end, and each line has room for its evidence.
- **Corrections on the margin sheet:** the gross profit analysis has a line for journals, as the sales analysis does, and shows whether it agrees to the lead sheet. The turnover reconciliation shows what is left to explain.
- **An exception from a sale:** "Log exception" opens the usual form with the amounts filled in, so you can say what was wrong before it is kept.

### Changed (working papers)
- **Checks in words:** every paper says "Agrees to the trial balance" or "Agrees to the invoice" where it used to show a symbol that needed the legend.
- **Sheet names:** the tabs of an exported paper carry the name of the paper beside its reference. The first column stays in view on wide sheets.

### Faster saving
- **Large ledgers:** a save with 50,000 ledger lines takes about a third of the time it did, and a paper opens sooner. The app reads the ledger again only when it changed.
- **Long engagements:** the history used to keep a full copy of every working paper with each save, so each save took longer than the last. It now records the papers that changed. Files saved by earlier versions open as before and carry on.
- **Before you go back to an older version:** once this version has saved a change to an engagement, versions up to 1.2.0 can't open it. They list it as unavailable and say "The engagement records could not be read or verified." Nothing is lost: open it with this version again. Update every computer that shares a client folder at the same time. From this version on, the app says in plain words when a file was saved by a newer one.

### Fixed (typing and opening)
- **Amounts such as 1.234,56:** a cell in a paper refused them, though the forms took them.
- **A paper opened during a save:** it could show schedules from before the save beside figures from after it. It is now made again from one version.

### Fixed (adding documents)
- **Many documents at once:** each one used to be listed by itself, so 20 documents could take a minute on a slow computer, and a save made meanwhile could be refused. They are now stored and listed together, and a save that meets another change of your own waits and tries again.
- **Documents that never reached the list:** a name with brackets, a % or an accent was stored but not listed, and nothing said so. It is now listed in letters a reference can hold, and two documents with one name and different kinds are both listed.
- **"Check the folder":** one document it could not list, such as one with brackets in its name, an empty one or a hidden Mac file, used to stop all the others. It now lists the rest and names each one it left out, with the reason. A document changed after it was listed is still never swapped in quietly.

### Fixed (saving while papers open)
- **Reloading in the middle of a save:** the page now waits for the save it had already sent before it sends the next one, instead of being refused once and trying again.
- **A save that waited for papers:** after opening many papers one after another, the next save waited until every one of them was made, which took up to a minute on a slow computer. A save no longer waits for a paper, and a paper that isn't wanted any more is given up.

### Fixed (Mac)
- **A save that could hang:** now and then, filling the lead sheets or saving a large file on a Mac waited for minutes and then failed. The app now hands large work to the engine in a way that macOS can't stall.

### Fixed (working papers)
- **A question about two versions that nobody made:** when the app read the file at the moment it saved, and you typed in the same cell again, it could say the file was changed in two places. It now waits for its own save before it compares.
- **The direction of income:** the movement % on lead sheets showed more income as a fall, because income is held as a credit. More income now shows as a rise. The sales analysis also shows the movement % of the whole year.
- **Words that were cut off:** the forms for sales tests, cut-off, number sequence and tax reconciliation show the whole text, and the sales tests keep the item in view while you scroll sideways.
- **Tax periods in order:** the turnover reconciliation lists the two-month periods from the first month of the client's year.
- **A February year-end:** the paper for expenses could not be exported for a year ending on 28 February in a leap year, and a few checks started the year on 29 February or 2 March. The year now starts on 1 March, and the next year of a February year-end ends on the last day of February.
- **An invoice that differs from the ledger:** section 5 of the Excel paper could show its amount with VAT beside a ledger amount without. It now shows the amount before VAT, so the variance is the real one. The class schedules also show the invoice's description, the ledger amount including tax and the tax recalculation, as on screen.

### Restored
- **The original tests and column names on every paper:** the three lead steps have their first wording again in all 30 sections, and the 13 procedures that opening balances, accounting records, related parties and later events started with are back, ahead of the ones added since. The column and field names of the planning, completion, findings and turnover papers are the original ones again, and the Excel paper shows the tested coverage against the lead sheet.

### Added
- **An occurrence sheet for expenses:** 750.40 sets each ledger entry chosen beside its invoice, with every test under its full name (VAT treated correctly, Recalculate VAT, Invoice casts, Capital in nature, In name of company, Classification correct, In this financial year, Goods or services received, Approved by the client) and the evidence seen, what had to be asked and how it was answered, the errors found, the accounts with no item, and a conclusion. It questions what an auditor would: another amount, another year, no VAT, VAT that does not work out, one supplier on two kinds of expense, the same invoice twice, no proof of receipt or approval. What is filled in there counts as the result of the sample. An invoice that covers several entries is entered as it stands, with the part that belongs to this one, so its VAT and total are tested on the whole invoice. Dates are typed with the year first, so 03/01/2025 can't be misread. Below the table, each item lists what the ledger says, what the document says and the result of each test. The Excel file has the same sheet. The expenses paper uses no tick symbols or codes that need a key. The invoices by class follow at 750.40-A. An expense of another year is marked as such even when its invoice is dated in this one, and the parts of the sample add up to the whole, an item with no invoice included.
- **What became of an error:** clearing an exception asks whether it was corrected, not corrected, clearly trivial or no error after all. One that was not corrected is counted as uncorrected, with what correcting it would do to profit.
- **Completeness by month:** the completeness sheet shows each account's ledger total for every month, so a missing or doubled monthly cost stands out, with room for what the months show.
- **A look of its own:** every screen is set out like a bound audit file. The sheets of a paper are listed under it in the index, signatures and open points stand in the margin, and wide schedules use the whole page. Negative figures are in brackets. Misstatements are a short statement instead of a row of boxes. Dark colours follow the computer's setting. The two typefaces ship with the app under the SIL Open Font License, so nothing is loaded from the internet.
- **Text is checked for readability:** a new screen test opens every main screen in light colours, dark colours and a narrow window, and fails if any text is too faint or falls outside the window.
- **Starting the app explains itself:** a missing or old Node.js or Python, a missing Excel package, a port in use and a ZIP that wasn't extracted each get a plain message with the steps to fix it. On Windows the Microsoft Store's Python shortcut is no longer mistaken for Python, and the `py` launcher is used when Python isn't on PATH. The Excel package can be installed from the start-up window, after asking.
- **A newer copy finds your clients:** a new version extracted to a new folder uses the client files of the copy used before, where they are. The README explains how to update.
- **Home shows where the file stands:** five stages from client records to sign-off, what each still needs, and one next step that opens the right place. What an AI assistant is doing is below it, and moves to the top when it needs a decision.
- **Open what the app writes:** after a letter or a working paper is saved, a link opens a copy. The message used to show only a path.
- **Long pages list their parts:** planning and completion have a line of links at the top, with how much is left in each part.
- **Do the work on the working paper:** every section has a Work to do page with its procedures, what was found, the evidence and the conclusion. Add a document there and it becomes the evidence. A procedure counts as tested only once it has evidence, and until then it is kept as in progress. The list of papers shows how far each one is.
- **Record the result of each sample on the paper:** the items chosen for a section are listed there, each with its document amount, evidence and result. Only revenue had a screen for this, so a file with any other sample could not be signed off from the app.
- **Check totals and names:** Sign-off runs the two checks that need a result file, on every section's working paper, and keeps the results in `07_Review_Closeout/checks`. A person still records each outcome. Agents and scripts can use `run-review-checks`.
- **Sealed files can be read:** the working papers of a sealed file open as they were signed, with nothing to type in. They used to show only a message.
- **Bring in client records by choosing a file:** Data has one place for the trial balance, the general ledger, last year's trial balance and the customer or supplier ageing. Choose or drop an Excel or CSV file, check the row count, totals and first lines, then bring it in. The original is kept in `01_Source_Data`. Once the trial balance and the ledger are both in, they are compared straight away.
- **Replacing a wrong or corrected file:** a corrected file for the same period can take the place of the earlier one, with a reason. The earlier one stays on file and in the history. Comparatives carried forward from last year's file can't be replaced.
- **Work done on a replaced file is caught:** when a trial balance is replaced, Data and Sign-off name the lead sheet accounts that still show the earlier balance, and one click updates them and keeps the journals. When a ledger is replaced, samples chosen from the earlier one have to be chosen again. The comparison has to be run again and an earlier review no longer counts as current.
- **Unsafe workbooks are refused:** a workbook that would unpack to more than 300 MB is turned away before it is opened, and stray cells far outside the table no longer slow an import down. Macros are never run and links to other workbooks are never followed.
- **Month by month:** Data shows revenue, cost of sales, margin and costs for each month of the year, straight from the ledger, and any one income or cost account against its average month. The page used to stay empty unless an agent filled it.
- **Exceptions and journals in plain words:** the forms ask what was expected and what was found. Accounts are chosen from the trial balance, and the statement follows from the account.
- **Samples from the ledger:** choose a section, tick its accounts and pick from their postings, or use a list from the client. The app shows how many items there are and what they add up to. The population used to be typed in as code.
- **Your work saves itself:** a change is written to the client's file about a second after you stop typing, and the top bar says whether everything is saved. A file with a sign-off on it is the exception, because saving clears the sign-off. If a save is refused, the reason stays on screen and nothing typed is lost. If someone else changed the same thing, you choose which version to keep.
- **The screens are tested in a real browser:** every change now runs an audit through the screens on Linux and Windows and keeps a picture of each step. The tooling is for development only and is not in the release.
- **Accounts in no section:** Data & evidence lists every trial balance account that no section covers. Add each one to a lead sheet, or record why it is left out (`planning.accountExclusions` for agents). Accounts left out are listed with their balances and reasons in the close-out pack.

- **Complete Excel working papers:** exporting a section now writes every schedule with something recorded on it, each on its own sheet with its purpose, the work asked for, the figures, the calculated result, exceptions and its own conclusion. That covers the catalogue schedules, the `750.40` vouching classes and the papers under 700, 720 and 750. Schedules opened and left blank are listed by reference. The workbook also holds the ledger tie-out for the section's accounts, the misstatements for the file compared with materiality, and the evidence referred to, with links both ways.

- **Lead sheets filled from the trial balance:** Data & evidence suggests a section for each account that has none, says which words in the account name point there, and fills the lead sheets in one click with current and prior-year balances. Sections that aren't in the file yet are added with their standard procedures. An account whose name doesn't settle it stays on the list as unplaced and still blocks sealing. Accounts placed by name are listed until someone checks them, and can be moved. The exported lead sheet shows the reason and who checked it. The same is available as `eaf section fill` and as `fillLeadSheets` on the MCP `import_dataset` tool.

- **Specific procedures for 21 areas:** group loans, counterparty loans, borrowings and leases, bank facilities, share capital, reserves, current tax, deferred tax, tax expense, opening balances, accounting records, indirect tax, finance costs, other income, related parties, later events and going concern, inventory, investment property, financial assets, investment income and intangible assets. They used to have one generic line per assertion. Each new procedure says what to do, which risk it answers and which schedule the work goes on, and the exported paper links to that schedule. The other areas now name the schedule too.
- **Procedures for a file in progress:** the last step of a section offers the standard procedures it doesn't have yet. Adding them keeps everything tested, reworded, added by hand or named in the risk register. Older standard wording that nobody worked on is marked not applicable, with the reason. Also available as `eaf section procedures` and as `standardProcedures` on the MCP `update_schedule` tool.
- **The right edition of the fraud and going concern standards:** periods beginning on or after 15 December 2026 get the procedures and references for ISA 240 (Revised) and ISA 570 (Revised 2024). Earlier periods keep the earlier ones. See `docs/standards.md`.
- **Draft letters and reports in Word:** the engagement letter, management representation letter, letter to those charged with governance, management letter and auditor's report are drafted from what the file holds. Each one is marked as a draft, leaves the signature, name and date blank, and shows in square brackets what the auditor still has to write. The auditor's report follows the opinion the auditor recorded and never chooses one. Also `eaf export letter`.
- **Planning and completion papers in Excel:** one workbook with acceptance and independence, materiality, risks, controls and their tests, service organisations, completion, control weaknesses, reporting and misstatements. Also `eaf export file-papers`.
- **Tests of controls, service organisations, other information and control weaknesses** each have a record in Planning or Completion.
- **Reportable irregularities (South Africa):** a record of each matter considered, the dates section 45 sets, and drafts of the first report, the notice to the management board and the second report. The auditor alone records whether a matter is reportable. Files for other countries don't show it.
- **Country:** can be chosen for a new file and changed in the engagement profile.

### Changed
- **Excel papers are easier to read:** what was done and found has the widest column of the procedures, an account that was not sampled no longer gets an empty sheet, and a journal shows its reason instead of the kind of error.
- **Quicker with a large ledger:** with 50,000 ledger lines, reading a file before bringing it in takes about half the time, and each save no longer sends the whole ledger to the screen again.
- **Risks, walkthroughs, estimates and later events** each open as a form that fits a laptop screen. They used to be tables up to twelve columns wide that ran off the side.
- **Plain words on every screen:** planning, findings, completion, settings, the review checks and the role window say what they mean. What is stored, and every audit control, is unchanged.
- **One slim bar at the top** with the client, year end and materiality, in place of three.
- **Sign-off says what is left in plain words:** the list is grouped by planning, papers, exceptions, completion and checks, one line for each paper, and each line opens the right place. It used to list every code separately.
- **One way to start next year's file:** the form says what is carried over and what starts empty.
- **The three steps every lead sheet shares** are in plain words and no longer mention links the exported papers don't have. A file in progress keeps any step already worked on.
- **New items before sign-off:** a control relied on needs a recorded test with a result, a recorded service organisation needs evidence and a conclusion, each control weakness needs the auditor's decision, and a South African file needs the auditor's record on reportable irregularities. Once the notice to the management board or the second report is due, the file asks for it too. Files already reviewed, signed or sealed are not affected.
- **Agents can't record the auditor's decisions:** `update_planning` and `update_completion` refuse the opinion and its basis, whether a weakness is significant and whether an irregularity is reportable.
- **South African files default to rand** when no currency is given.
- **A procedure marked Tested says where its work is:** the exported paper points to the schedule, to the items tested or to the conclusion, and says so when nothing is recorded on the schedule named.
- **Papers that cover the whole file:** opening balances, accounting records, journals, related parties and later events no longer ask for a lead sheet and a comparison of balances they don't have.
- **Reviewer names print once recorded:** the review cells on an exported paper used to stay blank whatever had been signed. The preparer, first reviewer and final reviewer now print with the date once the review gate holds that sign-off for this version of the file. If the file changed or was reopened afterwards, the cell is blank and a line says that the earlier sign-off no longer stands. Initials typed on a schedule are not a sign-off and are not printed as one. The lead sheets on screen follow the same rule.
- **Ticks have to be earned:** a lead sheet balance is ticked to the trial balance only when the two figures agree, and one that differs is named. A procedure is ticked only when Tested or Verified, with a tick for the kind of work it describes. A tested document is ticked only when it has an evidence reference and the documents cover the ledger amount. Every tested procedure used to carry the vouched-to-invoice tick. The legend covers every tick and marks those used.
- **A review can't be dated before the paper was prepared:** submitting, reviewing and final sign-off are refused while a paper carries a preparation date later than that day, or a typed review date earlier than its preparation date. The message names the papers. Files already signed or sealed keep their sign-offs, and exporting one with such dates prints a line on the paper.
- **Sealing needs every account covered:** a file can't be signed off or sealed while a trial balance account with a balance is in no section and has no recorded reason. A section named on a TB-GL reconciliation row does not count. A section taken out of scope covers its accounts only when it has a scope note or rationale. Sealed files are not affected. Unsealed files that were ready may show new items to clear.
- **One rule for journals:** only journals marked Adjusted or Posted change a balance, in the lead sheets, in the statements tie-out and in a rollforward. A rollforward used to carry a reclassification that was only Proposed or Approved into next year's comparatives.
- **New schedule status Recorded:** registers and assessments with no two amounts to compare, such as a share register, read **Recorded** when their entries are complete. They used to read Agreed.

### Fixed
- **An error the client did not correct stays in the total:** once its exception was cleared, a journal that was proposed or waived dropped out of the uncorrected misstatements in the Excel files and the checks before sign-off, while the screen still counted it. Both now count it.
- **An approval can't be dated in the future:** where a sign-off, review check or materiality confirmation says where it is recorded, a date that has not happened yet is refused with the reason. A year-end or period named in the same text is allowed.
- **Turnover reconciliation doubled the difference:** revenue carried as a credit was subtracted as a negative, so tax returns that agreed showed twice the revenue as unexplained. Revenue is now compared as the statements show it.
- A sample outside revenue can't be recorded as agreed when the document shows another amount.
- A result of the totals or names check counts only for the papers it looked at. After a change, the check has to be run again.
- Last year's trial balance can only be replaced by a file for the same year.
- The preview of a customer or supplier ageing shows the ageing columns.
- Leaving the page keeps unsaved work of every open client, not only the first.
- Column headings on the expense, sales and analytical papers follow the file's own year. They always said FY2026 and FY2025.
- **First open of a new install:** the app stayed on "Loading engagements" until a client existed. It now opens on the welcome page.
- **Currency and materiality of a new client:** what was entered on the new client form was ignored, so the file was created in US dollars with no materiality. Choosing a country now sets its currency, and you can still pick another.
- **The cursor stays put:** filling in one cell used to send the cursor and the scroll position back to the top of the page. Typing in planning and completion is also kept if the page reloads.
- **Dialogs keep what you typed:** clicking outside a form, or a refused save, used to throw it away. Escape closes a dialog, and asks first if you typed something. A problem is shown inside the form, next to the field it is about, and stays until it is dealt with.
- **False "updated elsewhere" notice:** it appeared after your own save.
- **Importing a trial balance that doesn't balance** says so, with the difference. A damaged Excel file is refused in plain words.
- **Schedules that could never be finished:** several stayed Open or showed an Exception however they were filled in, because the check needed something the columns didn't offer or read "None" as an amount. A test now finishes every standard schedule from its own columns. `FC.30` gained Opening accrual and Interest incurred, and `OB.20` gained Explanation.
- **Currency and year-end on exported schedules:** alerts used `$` whatever the file's currency, and checks that depend on the year-end were left undone.
- **Exported amounts due within a year** are numbers. They used to print as text, and a column headed Total could make the export's own check fail.
- **Months on the sales and gross profit analyses:** they run from the first month of the engagement's own financial year. They used to run from March to February whatever the year-end. Figures already typed stay with their month.
- **Changing a section's assertions in the wizard** no longer drops work on another assertion.
- **`420.30` Bank reconciliation:** the Outstanding items column is now part of the adjusted balance, where it used to be ignored. Enter deposits in transit as a plus and outstanding payments as a minus. A payment entered without the minus is pointed out, an item with no clearing date keeps the schedule Open, and an adjusted balance that doesn't add up shows as an Exception.
- **`FC.20` Interest recalculation:** a Ledger interest column was missing, so every row was an Exception for the full interest. Without that figure the schedule is now Open.
- **Rates typed as a percentage:** `9.25`, `9,25%` and `0.0925` mean the same on `FC.20`, `550.40`, `620.20`, `II.20`, `395.10` and `795.10`. `9.25` used to be read as 925%.
- **Other schedules whose columns didn't match their check:** `65.50` adds up the tax, social security and levy columns shown. `347.20` has a TB column, `INV.60` a Quantity column, and `IA.20` columns for the asset and its licence agreement, which its open rights check asked for. `795.20` compares each component with its own ledger amount, where it used only the first, so opposite differences no longer cancel out.
- **Rolled-forward lead sheets:** filling the lead sheets gives accounts carried from last year their current balance, where they used to stay at nil.
- **Exporting after the senior review no longer cancels it:** a working paper or client request exported into the engagement folder is logged with its hash and left out of the revision. An exported file that is edited by hand still counts as a change.
- **Exported sample grid:** the population, excluded items, key items and start come from the saved selection. The grid used to show the sample size as the population. With no saved selection it says that the population isn't recorded.
- **Exported exceptions:** each shows what was found, its amount and how it was cleared, and exceptions raised in the app under a section's full name are no longer missed.
- **Printing:** row heights follow the text, so procedures and conclusions are no longer cut off, and each printed page repeats the paper's title. Text starting with `=` stays text.
- **Posted journals reach the lead sheets:** saving or posting a journal now updates Unadjusted, Adjustments and Final on both accounts, and the Excel lead sheet names the journals behind a changed balance. Files saved earlier are corrected when they are opened. A journal to an account that is on neither the trial balance nor a lead sheet is reported.
- **Financial statements tie-out:** the adjusted trial balance total entered is checked against the trial balance after posted journals. Two matching numbers used to pass whatever they were. The total is total debits, or the net total of the sections named, such as the asset sections for total assets.
- **Decimal commas (`engine/amounts.py`):** amounts written as `1 000,50` or `1.000,50` are read as 1000.50. The importer used to drop every comma, so they came in as 100,050 and the trial balance still balanced. Amounts typed into schedules, materiality and completion follow the same rules, and `(1 000,50)` reads as a negative in schedules. A lone `1,234` typed into the app still means 1234.
- **Schedules that said Agreed on nothing (`area-calculators.js`, `wp-templates.js`):** a schedule reads **Agreed** only when each filled row holds amounts that were compared. Blank rows, unrecognised columns, one-sided comparisons and text in an amount column now leave it **Open** and say what is missing. One meaningless row used to return Agreed on 75 of the 131 schedules.
- **Totals the preparer enters:** closing balances, net amounts, headroom and similar totals are recalculated on 17 schedules, and a recorded difference that isn't nil shows as an Exception instead of being ignored.
- **`795.10` Current tax:** the client's charge and taxable profit are compared with the calculation. The rate can be entered as `0.27`, `27` or `27%`.
- **`OB.10` after a rollforward:** the prior closing balances that a rollforward fills in are now read by the opening balance check.
- **Importing:** the format is worked out from the whole file. A file that mixes formats, or whose only evidence is amounts such as `1,234`, is refused with the row and both readings, and the format can then be chosen (`amountFormat`: `auto`, `decimal-point` or `decimal-comma`; `--amount-format` in the CLI and **Amount format** in the import window). A comma-separated row whose unquoted `1000,50` was cut into two cells is refused too.
- **Semicolon and Windows CSV files:** files saved by Excel with semicolons between columns, or in the Windows character set, can be imported.
- **Re-importing a misread file:** importing the same file again replaces a batch that was read with different amounts, ageing columns included, and records which batch it replaced. Re-import any file with decimal commas that was imported with version 1.2.0 or earlier.

## [1.2.0] - 2026-12-26

### Added
- **One-click Year-on-Year Engagement Rollforward (PR #7):** New `rollforward_engagement` engine command (CLI `roll-forward` / `rollforward-engagement`, `POST /api/engagements/:id/rollforward`, MCP `rollforward_engagement`, and **Roll forward** buttons in Home and Settings). The next-year engagement carries the source engagement's final adjusted trial balance as a committed read-only prior-year comparative, seeds the `OB` (ISA 510) opening-balance baseline, and keeps the client profile, framework, reference scheme, lead-sheet mappings, scoped optional sections, materiality benchmark choice, and recurring risk notes. Current-year TB/GL, samples, exceptions, journals, evidence, sign-offs, review gates, and seal state are reset. The source engagement is never modified (even when sealed), and `rolledForwardFrom` records its prior `sealHash`.
- **`750.40` Substantive Invoice Vouching schedules (PR #8):** Opening the `750` Other expenses lead sheet now creates one expense-class vouching schedule per lead-sheet account (`750.40-A`, `750.40-B`, …), which previously stayed empty because TB import never created expense classes. Each class loads the selected `750` samples for its account (falling back to its imported GL lines), with a **Load remaining ledger lines** button. The 20-column table records the GL transaction, the supporting document (date, invoice number, supplier, description, excl/VAT/incl), and the work done: VAT treated correctly, recalculated VAT, invoice casts, capital in nature, in name of company, and classification. Captured and verified documents roll up live into the `750` header and into the `750.90` conclusion (`% verified`).
- **MCP `update_schedule` vouching support (PR #8):** `update_schedule` accepts a `vouching` array for `750`; each entry identifies a row by `rowId`, `sampleId`, or `sourceRow` and records the supporting-document fields and/or work-done checks, deriving missing expense classes first. `read_engagement` now exposes the imported GL lines as a read-only `glLines` projection.
- **README preview gallery (PR #6):** A **Preview** section near the top of `README.md` shows the Engagement Home, the `420`, `630`, and `750` lead sheets, and the senior review checklist and misstatement summary for the synthetic Karoo Industrial Supplies (Pty) Ltd engagement.

### Fixed
- **`750.30` Analytical PM (PR #8):** The analytical review now uses the engagement's confirmed performance materiality instead of `0.00`, so only movements above PM are flagged. If no PM is set, nothing is flagged.
- **`750.50` Completeness GL pull (PR #8):** Ledger lines held and a new **GL lines** count are pulled from the imported general ledger (or the TB–GL reconciliation), compared with the trial balance before audit adjustments, and marked Agreed when the difference is below `0.01`. Manually entered ledger totals and statuses are kept.
- **`750.40` class index footer (PR #8):** "Classes carrying a schedule" now totals the lead-sheet final balance instead of `0.00`.

### Changed
- **Version** bumped to `1.2.0` in `package.json`, `pyproject.toml`, the release manifest, and the server, CLI, doctor, and MCP server version constants.

## [1.1.1] - 2026-12-26

### Fixed
- **MCP `propose_journal` validation (`tools/mcp-server.mjs`):** Exposed `assertion`, `owner`, `basis`, `drAmount`, and `crAmount` on `propose_journal`'s input schema and mapped them cleanly onto journal records with sensible defaults so MCP callers no longer fail with `422 EVALIDATION`.
- **Pure-MCP section coverage for close-out & seal (`tools/mcp-server.mjs`):** Extended `update_schedule` to mirror schedules into `leadSheet.schedules` and accept section-level coverage fields (`code`, `name`, `mode`, `scoped`, `linkedTo`, `assertions`, `procedures`, `leadSheet`, `accounts`, `leadSheetConclusion`, `notes`, `scopeNote`, `rationale`, `dormantTemplate`, `documentedZeroScope`) while keeping `expectedRev` and preparer-only guardrails enforced—enabling pure-MCP engagements plus human sign-offs to clear `coverageOpen` to `0` and complete `prepared` → `reviewed` → `final` → `seal`.
- **Age-analysis subledger imports (`engine/audit_engine.py`):** Added age-analysis header detection and parsing (`Debtor`/`Customer`/`Supplier`/`Vendor`, `Current`, `30`/`60`/`90`/`120+` days, `Total`, `Recast`) for `kind="subledger"` in both CSV and XLSX, skipping summary `Total` rows and isolating debtors vs. creditors vs. GL subledger subtypes so multiple subledgers for the same fiscal period import without false overlap conflicts.
- **Financial year normalization (`engine/audit_engine.py`, `tools/mcp-server.mjs`):** `create_engagement` / `init-engagement` now normalizes `"FY2026"`, `"fy2026"`, `"FY 2026"`, and `"2026"` to `"2026"` while continuing to reject invalid non-year strings.

## [1.1.0] - 2026-12-25

### Licensing
- **License** switched from the PolyForm Shield License 1.0.0 to dual licensing under the **GNU Affero General Public License v3.0 (AGPLv3)** plus a **Branten Solutions (Pty) Ltd** commercial license (see [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)). Forks and modifications that are distributed or network-hosted must stay open source under AGPLv3; audit firms wanting commercial terms can contact Branten Solutions at `info@brantensolutions.co.za`.
- **Contributor License Agreement** added to [CONTRIBUTING.md](CONTRIBUTING.md) so outside contributions can be distributed under both AGPLv3 and the Branten Solutions commercial license. Contributors keep their copyright.

### Security & Hardening
- **MCP optimistic concurrency (`tools/mcp-server.mjs`, `engine/audit_engine.py`):** Removed silent `expectedRev || meta.revision` fallbacks across MCP write tools and required explicit `expectedRev` on state-mutating calls (including `reconcile_tb_gl` and `select_sample` when `save: true`), returning structured `EREVREQUIRED` / `EREV` errors on missing or stale revisions.
- **MCP pause & HITL checkpoint enforcement (`tools/mcp-server.mjs`, `tools/agent-hub.mjs`):** Mutating MCP engagement tools are now refused with structured `EPAUSED` or `ECHECKPOINT_PENDING` errors while `pauseRequested` is active or a human checkpoint is pending, while read-only and harness coordination tools remain available.
- **Signed Ed25519 checkpoint approvals (`engine/audit_engine.py`, `tools/agent-hub.mjs`, `tools/eaf-cli.mjs`, `server.mjs`):** Plumbed `approvalReceipt` / `--approval-receipt` and deterministic checkpoint `commandId` through HTTP, CLI, and `decide_checkpoint` into `apply_app_command` so partner materiality confirmations work cleanly when signed approvals are enabled.
- **HTTP CSRF & preferences hardening (`server.mjs`):** Enforced loopback-only `Origin` validation (`403 EORIGIN`) on state-changing HTTP methods, strict `application/json` `Content-Type` validation (`415 ECONTENTTYPE`) on JSON routes (preserving binary evidence uploads), and removed the unvalidated disk-write fallback in `PUT /api/preferences`.

### Release & Documentation
- **Release bundle** now includes `pyproject.toml` and `COMMERCIAL-LICENSE.md` alongside `LICENSE`.
- **README** documents all five ISA 530 sampling methods (`key_plus_residual`, `systematic_count`, `monetary_unit`, `random_seed`, and `full_population`) and the larger `examples/apex-widgets-full-fy2026/` synthetic fixture (65 accounts, 816 general-ledger lines, and `generate_full_fixture.py`) alongside the bundled `examples/apex-widgets-fy2026` demo.
- **Hygiene scanner** allows the official Branten Solutions company name and contact details (`brantensolutions.co.za`, `info@brantensolutions.co.za`) while continuing to flag other personal references.
- **Version** bumped to `1.1.0` in `package.json`, `pyproject.toml`, the release manifest, and the server, CLI, doctor, and MCP server version constants.

## [1.0.0] - 2026-12-24

### Added
- **Source-available public release** under the PolyForm Shield License 1.0.0.
- **Deterministic Python 3.11+ audit engine** (`engine/`) with cross-platform file locking (`msvcrt` / `fcntl.flock`), decimal-safe math, optimistic concurrency revisions, append-only `audit.log`, and hash-chained history.
- **10-phase ISA workflow engine** (`engine/workflow.py`) driving `00_setup` through `09_review_seal` with checkpoint gating (`materiality_proposal`, `sampling_plan`, `working_paper_review`, `exception_disposition`, `journal_proposal`, `senior_review_submission`).
- **Dual-scheme audit catalog** covering 27 canonical areas (`A01`–`A27`) and 131 schedules with live `CaseWare` ↔ `International` reference switching and `tools/area-bridge.mjs` Node bridge.
- **Built-in MCP server** (`tools/mcp-server.mjs`) exposing 28 typed tools, 5 resources, and 5 prompts over stdio and `POST /mcp`, strictly enforcing `preparer`-only agent permissions.
- **Agent Hub & real-time SSE** (`tools/agent-hub.mjs`, `GET /api/events`) with live telemetry, Pause/Resume controls, activity diff stream, and HitL Approval Inbox.
- **Canonical `live.ndjson` auto-sync** across mutating CLI, HTTP, and MCP operations.
- **Configurable firm preferences** (`firm-preferences.json`), jurisdiction presets, dynamic currency symbols, and Bring-Your-Own-PDF standards support (`/api/standards/ifrs-for-smes.pdf`).
- **Synthetic demo fixture** (`examples/apex-widgets-fy2026/`) — fictional Apex Widgets Ltd FY2026 with tied-out TB/GL, fixed asset register, sampling verification, and sample evidence files.
- **Automated hygiene scanner** (`tools/hygiene-check.mjs`), cross-platform launchers (`Start-External-Auditor-Framework.cmd`, `eaf.cmd`, `start.sh`, `eaf`), and GitHub Actions CI matrix (`ubuntu-latest`, `macos-latest`, `windows-latest`).
- **Agent playbooks** (`AGENTS.md`, `CLAUDE.md`, `.mcp.json.example`, `docs/agent-setup.md`).
- **New External Auditor Framework mark** (`eaf-logo.png`) in the app deep-green and cream palette, with refreshed synthetic-demo screenshots (`docs/assets/home.png`, `docs/assets/workpapers.png`).
- **Agent-assisted setup and quickstart documentation** covering local installation, MCP configuration, and running the synthetic demo.
- **Self-contained downloadable release bundle** carrying docs, screenshots, synthetic demo fixture, launchers, metadata, and license for Git-clone-free setup.
- **Release automation** publishing the release bundle with `SHA256SUMS.txt` checksums via GitHub Releases, plus a CI release-build verification check.

### Removed
- No bundled copyrighted standards PDFs or Base64 blobs.
- No firm-specific, client-specific, or training-material provenance metadata.
- No hardcoded personal paths, legacy migration scripts, or single-platform lock dependencies.

[Unreleased]: https://github.com/brantenK/external-auditor-framework/compare/v2.0.0...HEAD
[2.0.0]: https://github.com/brantenK/external-auditor-framework/compare/v1.2.0...v2.0.0
[1.2.0]: https://github.com/brantenK/external-auditor-framework/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/brantenK/external-auditor-framework/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/brantenK/external-auditor-framework/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/brantenK/external-auditor-framework/releases/tag/v1.0.0
