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

## Sources read

| Source | Read on |
|---|---|
| IAASB, Handbook 2026 edition, volume 1: effective dates of ISA 240 (Revised) and ISA 570 (Revised 2024) | 29 December 2026 |
| ISA 240 (Revised) and a summary of ISA 570 (Revised 2024), as published by member bodies | 29 December 2026 |
| IRBA, Board Notice 911 of 2026, Government Gazette of 24 April 2026 | 29 December 2026 |

Check for newer versions before each engagement.
