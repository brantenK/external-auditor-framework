# Standards this project follows

External Auditor Framework gives a registered auditor working papers, procedures and draft letters to work from. They are aids to the auditor's own judgement. They don't replace the standards, and using them doesn't show that an audit complied with them. The auditor decides what an engagement needs, what the evidence shows and what the report says.

Everything here is written for this project in its own words. No text is copied from the standards, from IRBA guides or from any firm's templates. Read the standard itself before relying on a paper.

## Which edition applies

The edition follows the engagement's period. The period is taken as the twelve months up to the year-end, unless `planning.periodStart` records another first day. `planning.revisedStandardsAdoptedEarly: true` applies the revised standards to an earlier period. The auditor sets it, and it covers both standards together.

| Standard | Periods beginning before 15 December 2026 | Periods beginning on or after 15 December 2026 |
|---|---|---|
| Fraud | ISA 240 | ISA 240 (Revised) |
| Going concern | ISA 570 (Revised) | ISA 570 (Revised 2024) |

The rule is in `catalog.js` (`revisedStandardsApply`). The procedures for journals, later events and going concern change with it, and so do the references printed on exported papers.

## South Africa

- IRBA adopts the ISAs for South Africa by board notice. Board Notice 911 of 2026 (Government Gazette, 24 April 2026) adopts the IAASB's 2025 handbook.
- That notice leaves out volume 2, the standard for audits of less complex entities. The IRBA board decided against it on 29 October 2024. This project therefore follows the full ISAs.
- Section 45 of the Auditing Profession Act 26 of 2005 covers reportable irregularities. The first report goes to the IRBA without delay once the auditor is satisfied, or has reason to believe, that one has taken place or is taking place. The management board is notified in writing within three days of that report. The second report follows within 30 days of the first and makes one of three statements. Section 44 limits when an unqualified opinion may be given.
- The app shows this record only when the file's country is South Africa. It works out the dates and drafts the three documents. It never says whether something is a reportable irregularity: only the registered auditor records that.

## Letters, reports and file records

| Paper or draft | Read with |
|---|---|
| Engagement letter | ISA 210 |
| Management representation letter | ISA 580 |
| Management letter and control weaknesses | ISA 265 |
| Letter to those charged with governance | ISA 260 (Revised), ISA 265 |
| Auditor's report | ISA 700 (Revised), ISA 705 (Revised), ISA 706 (Revised), ISA 570 for the period, and SAAPS 3 (Revised September 2025) in South Africa |
| Other information | ISA 720 (Revised) |
| Tests of controls | ISA 330 |
| Service organisations | ISA 402 |
| Reportable irregularities (South Africa) | Auditing Profession Act, sections 44 and 45 |

Every letter and report is a draft. It is marked as one on each page, leaves the signature, name and date blank, and puts square brackets where the auditor still has to write or choose something. The wording is this project's own. Compare it with the current standard, and with SAAPS 3 in South Africa, before it goes out.

What the auditor decides is typed by the auditor: the opinion, the basis for a modification, whether going concern is uncertain, whether a weakness is significant and whether an irregularity is reportable. Agents can't set any of these.

## Sources read

| Source | Read on |
|---|---|
| IAASB, Handbook 2026 edition, volume 1: effective dates of ISA 240 (Revised) and ISA 570 (Revised 2024) | 29 December 2026 |
| ISA 240 (Revised) and a summary of ISA 570 (Revised 2024), as published by member bodies | 29 December 2026 |
| IRBA, Board Notice 911 of 2026, Government Gazette of 24 April 2026 | 29 December 2026 |
| Auditing Profession Act 26 of 2005, sections 44 and 45 | 29 December 2026 |
| IRBA, SAAPS 3 (Revised September 2025) and its proposed 2026 revision, which wasn't final when read | 29 December 2026 |

Check for newer versions before each engagement.

## Open for a practising auditor

- **SAAPS 3:** the 2026 revision was only proposed when read on 29 December 2026. Check whether it is now final, and compare the draft auditor's report with it.
- **IRBA board notices:** a later notice, Board Notice 1019 of 2026 (4 December 2026), is cited in an earlier review of this project. It could not be found online when these sources were read, so nothing here rests on it. Read it before relying on this page.
- **Wording:** a registered auditor has not yet read the procedures, letters and report against the current standards.
