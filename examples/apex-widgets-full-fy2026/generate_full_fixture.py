#!/usr/bin/env python3
"""Deterministic generator & self-verifier for the Apex Widgets Ltd FY2026 full audit fixture.

Covers all 27 canonical audit areas (A01-A27) plus primary lead sheets 700 (Revenue),
720 (Cost of Sales), and 750 (Operating Expenses) with 65 accounts and 700+ balanced
double-entry general-ledger lines.

Zero external dependencies beyond the Python standard library and openpyxl.
Run from repo root or fixture folder:
    python examples/apex-widgets-full-fy2026/generate_full_fixture.py
"""

from __future__ import annotations

import csv
import json
import shutil
import subprocess
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Iterable

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

OUT_DIR = Path(__file__).resolve().parent
CENT = Decimal("0.01")


def d(val: int | float | str | Decimal) -> Decimal:
    return Decimal(str(val)).quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class Account:
    code: str
    name: str
    category: str       # Asset, Liability, Equity, Revenue, OtherIncome, COS, Employee, Opex, Finance, Tax
    statement: str      # BS or IS
    areas: tuple[str, ...]
    py_balance: Decimal # FY2025 closing balance (Dr +, Cr -)


# Exact 65-account Chart of Accounts covering A01-A27 + 700/720/750
# Note: FY2025 BS + P&L balances below are asserted to sum to EXACT 0.00!
ACCOUNTS: list[Account] = [
    # Cash & Cash Equivalents (A07 / 420 / BS-40)
    Account("1000", "Cash at Bank - Main Operating Account", "Asset", "BS", ("A07", "A01", "A02"), d("285400.00")),
    Account("1010", "Cash at Bank - Reserve Savings Account", "Asset", "BS", ("A07", "A26"), d("120000.00")),
    Account("1020", "Petty Cash Imprest Float", "Asset", "BS", ("A07",), d("2500.00")),

    # Trade & Other Receivables (A05 / 430 / BS-30)
    Account("1100", "Trade Receivables Control", "Asset", "BS", ("A05", "700"), d("268500.00")),
    Account("1110", "Allowance for Expected Credit Losses", "Asset", "BS", ("A05",), d("-14200.00")),
    Account("1120", "Prepayments and Utility Deposits", "Asset", "BS", ("A05",), d("28400.00")),

    # Inventory (A23 / INV / BS-20)
    Account("1200", "Inventory - Raw Materials", "Asset", "BS", ("A23", "720"), d("142000.00")),
    Account("1210", "Inventory - Work in Progress", "Asset", "BS", ("A23", "720"), d("68500.00")),
    Account("1220", "Inventory - Finished Goods", "Asset", "BS", ("A23", "720"), d("174000.00")),
    Account("1230", "Inventory - Obsolescence Allowance", "Asset", "BS", ("A23",), d("-12500.00")),

    # Property, Plant & Equipment (A04 / 305 / BS-10)
    Account("1500", "PPE - Land and Buildings (Cost)", "Asset", "BS", ("A04",), d("640000.00")),
    Account("1505", "PPE - Land and Buildings (Accum Depr)", "Asset", "BS", ("A04",), d("-96000.00")),
    Account("1510", "PPE - Plant and Machinery (Cost)", "Asset", "BS", ("A04",), d("520000.00")),
    Account("1515", "PPE - Plant and Machinery (Accum Depr)", "Asset", "BS", ("A04",), d("-164000.00")),
    Account("1520", "PPE - Vehicles and IT Equipment (Cost)", "Asset", "BS", ("A04",), d("210000.00")),
    Account("1525", "PPE - Vehicles and IT Equipment (Accum Depr)", "Asset", "BS", ("A04",), d("-78000.00")),

    # Intangible Assets (A27 / INT / BS-11)
    Account("1600", "Intangibles - ERP and CAD Software (Cost)", "Asset", "BS", ("A27",), d("95000.00")),
    Account("1605", "Intangibles - ERP and CAD Software (Accum Amort)", "Asset", "BS", ("A27",), d("-38000.00")),

    # Investment Property (A24 / IP / BS-12)
    Account("1650", "Investment Property - Annex Warehouse (FV)", "Asset", "BS", ("A24",), d("340000.00")),

    # Other Financial Assets (A25 / OFA / BS-52)
    Account("1700", "Other Financial Assets - Listed Bond Portfolio", "Asset", "BS", ("A25", "A26"), d("85000.00")),

    # Group Loans & Investments (A08 / 347 / BS-50, A21 / RP)
    Account("1750", "Investment in Subsidiary - Apex Logistics Ltd", "Asset", "BS", ("A08", "A21"), d("150000.00")),
    Account("1760", "Intercompany Loan Receivable - Apex Logistics Ltd", "Asset", "BS", ("A08", "A21"), d("90000.00")),

    # Counterparty Loan (A09 / 348 / BS-51, A21 / RP)
    Account("1770", "Counterparty Loan Receivable - Harborview Holdings", "Asset", "BS", ("A09", "A21"), d("60000.00")),

    # Deferred Tax (A15 / 395 / TX-20)
    Account("1800", "Deferred Tax Asset", "Asset", "BS", ("A15", "A16"), d("26400.00")),

    # Trade & Other Payables (A06 / 630 / BS-60)
    Account("2000", "Trade Payables Control", "Liability", "BS", ("A06", "720"), d("-198400.00")),
    Account("2010", "Accrued Expenses", "Liability", "BS", ("A06", "A20"), d("-42600.00")),
    Account("2100", "Payroll Tax Payable (PAYE and Social)", "Liability", "BS", ("A06", "A03"), d("-31800.00")),
    Account("2110", "Leave Pay Provision", "Liability", "BS", ("A06", "A03"), d("-28400.00")),
    Account("2120", "Deferred Revenue - Service Contracts", "Liability", "BS", ("A06", "700"), d("-36000.00")),

    # Indirect Tax Control (A17 / VAT / TX-40)
    Account("2150", "Indirect Tax (VAT/GST) Control Account", "Liability", "BS", ("A17",), d("-24500.00")),

    # Current Tax Control (A14 / 695 / TX-10)
    Account("2200", "Current Income Tax Payable", "Liability", "BS", ("A14", "A16"), d("-38200.00")),

    # Bank Facility (A11 / 620 / BS-71)
    Account("2250", "Bank Overdraft and Revolving Facility", "Liability", "BS", ("A11", "A07"), d("-55000.00")),

    # Other Financial Liabilities & Leases (A10 / 550 / BS-70)
    Account("2500", "Long-Term Bank Loan - Summit Commercial", "Liability", "BS", ("A10", "A18"), d("-480000.00")),
    Account("2510", "Lease Liability - Premises and Equipment", "Liability", "BS", ("A10", "A18"), d("-145000.00")),

    # Share Capital & Reserves (A12 / 805 / BS-80, A13 / 810 / BS-81)
    Account("3000", "Share Capital - Ordinary Shares", "Equity", "BS", ("A12",), d("-250000.00")),
    Account("3010", "Share Premium Reserve", "Equity", "BS", ("A12",), d("-150000.00")),
    Account("3100", "Retained Earnings - Opening", "Equity", "BS", ("A13", "A01"), d("-680000.00")),
    Account("3200", "General Reserve", "Equity", "BS", ("A13",), d("-120000.00")),

    # Revenue (700 / IS-10)
    Account("4000", "Revenue - Domestic Widget Sales", "Revenue", "IS", ("700", "A05"), d("-2180000.00")),
    Account("4010", "Revenue - Service and Maintenance Contracts", "Revenue", "IS", ("700", "A06"), d("-340000.00")),
    Account("4020", "Revenue - Export Widget Sales", "Revenue", "IS", ("700", "A18"), d("-520000.00")),
    Account("4030", "Sales Returns and Customer Rebates", "Revenue", "IS", ("700", "A05"), d("48000.00")),

    # Other Income (A19 / OI / IS-30) & Investment Income (A26 / II / IS-60)
    Account("4200", "Other Income - Scrap, Disposal Gain and FV", "OtherIncome", "IS", ("A19", "A24", "A04"), d("-32000.00")),
    Account("4300", "Investment Income - Interest and Dividends", "OtherIncome", "IS", ("A26", "A25", "A08", "A09"), d("-24500.00")),

    # Cost of Sales (720 / IS-20)
    Account("5000", "Cost of Sales - Raw Material Purchases", "COS", "IS", ("720", "A23", "A06"), d("1120000.00")),
    Account("5010", "Cost of Sales - Direct Labour", "COS", "IS", ("720", "A03"), d("410000.00")),
    Account("5020", "Cost of Sales - Inbound Freight and Duties", "COS", "IS", ("720", "A23"), d("94000.00")),
    Account("5030", "Cost of Sales - Subcontract Machining", "COS", "IS", ("720", "A06"), d("168000.00")),
    Account("5040", "Cost of Sales - Inventory Movement Adjustment", "COS", "IS", ("720", "A23"), d("-36000.00")),

    # Employee Costs (A03 / 65 / IS-40)
    Account("6000", "Employee Costs - Administration Salaries", "Employee", "IS", ("A03",), d("360000.00")),
    Account("6010", "Employee Costs - Warehouse Wages and Overtime", "Employee", "IS", ("A03",), d("148000.00")),
    Account("6020", "Employee Costs - Bonuses, Payroll Tax and Benefits", "Employee", "IS", ("A03", "A20"), d("112000.00")),

    # Operating Expenses (750 / IS-70)
    Account("6100", "Operating Expenses - Rent and Utilities", "Opex", "IS", ("750", "A06"), d("128000.00")),
    Account("6110", "Operating Expenses - Commercial Insurance", "Opex", "IS", ("750", "A05"), d("34000.00")),
    Account("6120", "Operating Expenses - Audit, Legal and Professional", "Opex", "IS", ("750", "A20", "A22"), d("52000.00")),
    Account("6130", "Operating Expenses - Marketing and Travel", "Opex", "IS", ("750",), d("46000.00")),
    Account("6140", "Operating Expenses - Repairs and Maintenance", "Opex", "IS", ("750", "A04"), d("41000.00")),
    Account("6150", "Operating Expenses - Depreciation (PPE)", "Opex", "IS", ("750", "A04"), d("88000.00")),
    Account("6160", "Operating Expenses - Amortization (Intangibles)", "Opex", "IS", ("750", "A27"), d("19000.00")),
    Account("6170", "Operating Expenses - Bad Debt, ECL and Bank Charges", "Opex", "IS", ("750", "A05", "A07"), d("18600.00")),
    Account("6180", "Operating Expenses - IT, Cloud and Office Supplies", "Opex", "IS", ("750", "A02"), d("44500.00")),

    # Finance Costs (A18 / FC / IS-50)
    Account("6500", "Finance Costs - Loan and Lease Interest", "Finance", "IS", ("A18", "A10", "A11"), d("54000.00")),
    Account("6510", "Finance Costs - Foreign Exchange Loss (Net)", "Finance", "IS", ("A18",), d("8400.00")),

    # Income Tax Expense (A16 / 795 / TX-30)
    Account("7000", "Income Tax Expense - Current", "Tax", "IS", ("A16", "A14"), d("62500.00")),
    Account("7010", "Income Tax Expense - Deferred", "Tax", "IS", ("A16", "A15"), d("-6400.00")),
]

# Rebalance FY2025 Retained Earnings Opening so PY TB sums to EXACT 0.00
_py_sum_excl_re = sum(a.py_balance for a in ACCOUNTS if a.code != "3100")
_py_re_exact = -_py_sum_excl_re
ACCOUNTS = [
    Account(a.code, a.name, a.category, a.statement, a.areas, _py_re_exact if a.code == "3100" else a.py_balance)
    for a in ACCOUNTS
]
ACCT_MAP = {a.code: a for a in ACCOUNTS}


class LedgerBuilder:
    def __init__(self) -> None:
        self.rows: list[dict] = []
        self.ref_seen: set[str] = set()
        self.journal_count = 0

    def post(self, tx_date: str, ref: str, description: str, lines: Iterable[tuple[str, Decimal | int | float | str]]) -> None:
        if ref in self.ref_seen:
            raise ValueError(f"Duplicate journal reference: {ref}")
        self.ref_seen.add(ref)
        parsed: list[tuple[str, Decimal]] = [(code, d(amt)) for code, amt in lines if d(amt) != Decimal("0.00")]
        if not parsed:
            return
        total = sum((amt for _, amt in parsed), Decimal("0.00"))
        if total != Decimal("0.00"):
            raise ValueError(f"Unbalanced journal {ref} ({tx_date}): net={total}")
        self.journal_count += 1
        for idx, (code, amt) in enumerate(parsed, start=1):
            if code not in ACCT_MAP:
                raise KeyError(f"Unknown account code: {code} in {ref}")
            acct = ACCT_MAP[code]
            dr = amt if amt > 0 else Decimal("0.00")
            cr = -amt if amt < 0 else Decimal("0.00")
            line_ref = ref if len(parsed) == 1 else f"{ref}-{idx:02d}"
            self.rows.append({
                "date": tx_date,
                "reference": line_ref,
                "accountCode": code,
                "accountName": acct.name,
                "description": description,
                "debit": dr,
                "credit": cr,
                "balance": dr - cr,
                "period": tx_date[:7],
                "currency": "USD",
            })


def build_fy2026_ledger() -> LedgerBuilder:
    lb = LedgerBuilder()

    # 1. Opening balances (2026-01-01) — exact FY2025 BS closing + PY P&L rolled into 3100
    py_pnl = sum((a.py_balance for a in ACCOUNTS if a.statement == "IS"), Decimal("0.00"))
    opening_lines: list[tuple[str, Decimal]] = []
    for a in ACCOUNTS:
        if a.statement == "BS":
            bal = a.py_balance + (py_pnl if a.code == "3100" else Decimal("0.00"))
            opening_lines.append((a.code, bal))
    lb.post("2026-01-01", "OPN-2026-001", "Opening Trial Balance brought forward from FY2025", opening_lines)

    # 2. Monthly recurring operations (2026-01 through 2026-12)
    seasonality = [
        Decimal("0.88"), Decimal("0.92"), Decimal("1.04"), Decimal("0.98"),
        Decimal("1.02"), Decimal("1.08"), Decimal("0.96"), Decimal("0.94"),
        Decimal("1.06"), Decimal("1.10"), Decimal("1.05"), Decimal("1.12"),
    ]
    month_ends = [28 if m == 2 else (30 if m in (4, 6, 9, 11) else 31) for m in range(1, 13)]

    for idx in range(12):
        m = idx + 1
        mm = f"{m:02d}"
        s = seasonality[idx]
        me = f"2026-{mm}-{month_ends[idx]:02d}"
        mid = f"2026-{mm}-15"
        early = f"2026-{mm}-08"
        late = f"2026-{mm}-25"

        # Domestic widget sales (+15% VAT/GST output)
        dom_rev = (d("192000.00") * s).quantize(CENT)
        dom_vat = (dom_rev * Decimal("0.15")).quantize(CENT)
        lb.post(mid, f"INV-DOM-2026-{mm}", f"Domestic commercial widget sales - {mm}/2026", [
            ("1100", dom_rev + dom_vat),
            ("4000", -dom_rev),
            ("2150", -dom_vat),
        ])

        # Service & maintenance revenue (released from Deferred Revenue + direct)
        svc_rev = d("31500.00")
        svc_vat = (svc_rev * Decimal("0.15")).quantize(CENT)
        lb.post(me, f"INV-SVC-2026-{mm}", f"Calibration and maintenance contracts - {mm}/2026", [
            ("1100", svc_rev + svc_vat - d("3000.00")),
            ("2120", d("3000.00")),
            ("4010", -svc_rev),
            ("2150", -svc_vat),
        ])

        # Export widget sales (0% zero-rated indirect tax)
        exp_rev = (d("48000.00") * s).quantize(CENT)
        lb.post(late, f"INV-EXP-2026-{mm}", f"Export widget shipments (zero-rated) - {mm}/2026", [
            ("1100", exp_rev),
            ("4020", -exp_rev),
        ])

        # Credit notes / sales returns
        crn = (d("4200.00") * s).quantize(CENT)
        crn_vat = (crn * Decimal("0.15")).quantize(CENT)
        lb.post(late, f"CRN-2026-{mm}", f"Customer returns and volume rebates - {mm}/2026", [
            ("4030", crn),
            ("2150", crn_vat),
            ("1100", -(crn + crn_vat)),
        ])

        # Customer cash receipts (slightly lower than gross billings to grow receivables naturally)
        gross_billed = (dom_rev + dom_vat) + (svc_rev + svc_vat - d("3000.00")) + exp_rev - (crn + crn_vat)
        receipt = gross_billed - d("4200.00")
        lb.post(me, f"RCP-2026-{mm}", f"Customer EFT collections - {mm}/2026", [
            ("1000", receipt),
            ("1100", -receipt),
        ])

        # Raw material purchases (+15% VAT/GST input)
        rm_purch = (d("98000.00") * s).quantize(CENT)
        rm_vat = (rm_purch * Decimal("0.15")).quantize(CENT)
        lb.post(early, f"PUR-RM-2026-{mm}", f"Raw steel, alloys and fasteners - {mm}/2026", [
            ("5000", rm_purch),
            ("2150", rm_vat),
            ("2000", -(rm_purch + rm_vat)),
        ])

        # Inbound freight & subcontract machining
        frt = (d("8400.00") * s).quantize(CENT)
        subc = (d("15200.00") * s).quantize(CENT)
        subc_vat = (subc * Decimal("0.15")).quantize(CENT)
        lb.post(mid, f"PUR-SC-2026-{mm}", f"Inbound freight and subcontract machining - {mm}/2026", [
            ("5020", frt),
            ("5030", subc),
            ("2150", subc_vat),
            ("2000", -(frt + subc + subc_vat)),
        ])

        # Supplier payments
        pay_total = (rm_purch + rm_vat) + (frt + subc + subc_vat) - d("2100.00")
        lb.post(late, f"PMT-SUP-2026-{mm}", f"Scheduled supplier EFT settlement - {mm}/2026", [
            ("2000", pay_total),
            ("1000", -pay_total),
        ])

        # Monthly payroll & statutory deductions (direct labour + admin + warehouse + employer costs)
        dir_lab = d("37500.00")
        adm_sal = d("32500.00")
        wh_wag = d("13500.00")
        emp_tax = d("7200.00")
        withheld_paye = d("16800.00")
        net_payroll = dir_lab + adm_sal + wh_wag + emp_tax - withheld_paye
        lb.post(late, f"PAY-2026-{mm}", f"Monthly payroll run and statutory taxes - {mm}/2026", [
            ("5010", dir_lab),
            ("6000", adm_sal),
            ("6010", wh_wag),
            ("6020", emp_tax),
            ("2100", -withheld_paye),
            ("1000", -net_payroll),
        ])

        # Remit prior month statutory payroll taxes
        lb.post(early, f"TAX-PAYE-2026-{mm}", f"Statutory payroll tax remittance - {mm}/2026", [
            ("2100", d("16400.00")),
            ("1000", d("-16400.00")),
        ])

        # Monthly depreciation & amortization
        lb.post(me, f"DEP-2026-{mm}", f"Monthly PPE depreciation schedule - {mm}/2026", [
            ("6150", d("8100.00")),
            ("1505", d("-1600.00")),
            ("1515", d("-4200.00")),
            ("1525", d("-2300.00")),
        ])
        lb.post(me, f"AMR-2026-{mm}", f"Monthly ERP and CAD software amortization - {mm}/2026", [
            ("6160", d("1950.00")),
            ("1605", d("-1950.00")),
        ])

        # Monthly operating expenses (rent/utilities, insurance amort, IT/cloud, bank charges, marketing/repairs)
        lb.post(early, f"RNT-2026-{mm}", f"Factory utilities, rates and ancillary rent - {mm}/2026", [
            ("6100", d("11400.00")),
            ("1000", d("-11400.00")),
        ])
        lb.post(me, f"INS-2026-{mm}", f"Monthly commercial insurance amortization - {mm}/2026", [
            ("6110", d("3100.00")),
            ("1120", d("-3100.00")),
        ])
        lb.post(mid, f"IT-2026-{mm}", f"ERP cloud hosting, licenses and office consumables - {mm}/2026", [
            ("6180", d("4150.00")),
            ("6170", d("680.00")),
            ("1000", d("-4830.00")),
        ])
        lb.post(late, f"MKT-2026-{mm}", f"Marketing campaigns, travel and plant repairs - {mm}/2026", [
            ("6130", d("4200.00")),
            ("6140", d("3750.00")),
            ("1000", d("-7950.00")),
        ])

        # Monthly lease payment (principal + interest)
        lb.post(me, f"LSE-2026-{mm}", f"Lease installment - premises and equipment - {mm}/2026", [
            ("2510", d("2400.00")),
            ("6500", d("850.00")),
            ("1000", d("-3250.00")),
        ])

        # Indirect tax (VAT/GST) monthly settlement to tax authority
        vat_remit = d("18500.00")
        lb.post(me, f"VAT-2026-{mm}", f"Indirect tax (VAT/GST) periodic return payment - {mm}/2026", [
            ("2150", vat_remit),
            ("1000", -vat_remit),
        ])

        # Reserve savings interest & bond coupon accrual
        lb.post(me, f"INT-INC-2026-{mm}", f"Reserve bank interest credited - {mm}/2026", [
            ("1010", d("650.00")),
            ("4300", d("-650.00")),
        ])

        # Petty cash replenishment
        lb.post(me, f"PET-2026-{mm}", f"Petty cash float reimbursement - {mm}/2026", [
            ("6180", d("420.00")),
            ("1000", d("-420.00")),
        ])

    # 3. Quarterly loan repayments & intercompany / counterparty interest
    for q, qdate in [(1, "2026-03-31"), (2, "2026-06-30"), (3, "2026-09-30"), (4, "2026-12-31")]:
        lb.post(qdate, f"LON-PMT-2026-Q{q}", f"Long-term bank loan principal and interest Q{q}", [
            ("2500", d("18000.00")),
            ("6500", d("10200.00")),
            ("1000", d("-28200.00")),
        ])
        lb.post(qdate, f"IC-INT-2026-Q{q}", f"Intercompany loan interest - Apex Logistics Q{q}", [
            ("1760", d("2100.00")),
            ("4300", d("-2100.00")),
        ])
        lb.post(qdate, f"CP-INT-2026-Q{q}", f"Counterparty loan interest - Harborview Holdings Q{q}", [
            ("1770", d("1350.00")),
            ("4300", d("-1350.00")),
        ])

    # 4. Capital / Key-Item / Non-routine FY2026 transactions
    # Insurance annual renewal prepaid
    lb.post("2026-02-05", "INS-RNW-2026-01", "Annual commercial insurance policy prepayment", [
        ("1120", d("40800.00")),
        ("1000", d("-40800.00")),
    ])
    # High-value PPE addition (Key item > PM) — $45k cash deposit + $140k equipment term loan
    lb.post("2026-03-18", "CAP-PPE-2026-01", "Key Item: Acquisition of 5-axis CNC machining center (cash + term loan)", [
        ("1510", d("185000.00")),
        ("1000", d("-45000.00")),
        ("2500", d("-140000.00")),
    ])
    # Delivery truck addition
    lb.post("2026-05-12", "CAP-PPE-2026-02", "Acquisition of electric delivery truck", [
        ("1520", d("48000.00")),
        ("2510", d("-48000.00")),
    ])
    # PPE disposal with gain on disposal
    lb.post("2026-08-22", "DIS-PPE-2026-01", "Disposal of legacy lathe (cost 45,000, AD 37,500, proceeds 14,000)", [
        ("1000", d("14000.00")),
        ("1515", d("37500.00")),
        ("1510", d("-45000.00")),
        ("4200", d("-6500.00")),
    ])
    # Intangible software module addition
    lb.post("2026-04-09", "CAP-INT-2026-01", "ERP warehouse automation software module capitalization", [
        ("1600", d("42000.00")),
        ("1000", d("-42000.00")),
    ])
    # High-value bulk alloy purchase (Key item > PM)
    lb.post("2026-06-14", "PUR-KEY-2026-01", "Key Item: Bulk aerospace aluminum alloy contract", [
        ("5000", d("120000.00")),
        ("2000", d("-120000.00")),
    ])
    lb.post("2026-07-14", "PMT-KEY-2026-01", "Settlement of bulk aerospace alloy contract", [
        ("2000", d("120000.00")),
        ("1000", d("-120000.00")),
    ])
    # Intercompany group loan advance & partial repayment
    lb.post("2026-02-20", "IC-ADV-2026-01", "Working-capital advance to Apex Logistics Ltd (RP)", [
        ("1760", d("35000.00")),
        ("1000", d("-35000.00")),
    ])
    lb.post("2026-10-15", "IC-RCP-2026-01", "Partial loan repayment from Apex Logistics Ltd (RP)", [
        ("1000", d("20000.00")),
        ("1760", d("-20000.00")),
    ])
    # Dividend received from listed bond/fund & extra bond purchase
    lb.post("2026-07-02", "OFA-BUY-2026-01", "Purchase of short-duration treasury bond tranche", [
        ("1700", d("15000.00")),
        ("1010", d("-15000.00")),
    ])
    lb.post("2026-09-10", "INV-DIV-2026-01", "Annual investment distribution received", [
        ("1010", d("6800.00")),
        ("4300", d("-6800.00")),
    ])
    # Scrap sales (other income)
    lb.post("2026-11-06", "OI-SCRAP-2026-01", "Metal scrap and offcuts salvage proceeds", [
        ("1000", d("9400.00")),
        ("4200", d("-9400.00")),
    ])
    # General Reserve transfer & small bank overdraft repayment
    lb.post("2026-04-30", "EQ-RES-2026-01", "Board-approved transfer to general reserve", [
        ("3100", d("20000.00")),
        ("3200", d("-20000.00")),
    ])
    lb.post("2026-09-20", "FAC-2026-01", "Partial paydown of revolving overdraft facility", [
        ("2250", d("15000.00")),
        ("1000", d("-15000.00")),
    ])
    # High-value export shipment (Key item > PM)
    lb.post("2026-11-19", "INV-KEY-2026-01", "Key Item: Special export tooling order (North Atlantic)", [
        ("1100", d("95000.00")),
        ("4020", d("-95000.00")),
    ])
    lb.post("2026-12-22", "RCP-KEY-2026-01", "Partial settlement of special export tooling order", [
        ("1000", d("55000.00")),
        ("1100", d("-55000.00")),
    ])
    # Audit & legal fees billed across the year
    lb.post("2026-03-27", "PRO-2026-01", "Statutory audit fee - FY2025 closeout", [
        ("6120", d("28000.00")),
        ("1000", d("-28000.00")),
    ])
    lb.post("2026-10-28", "PRO-2026-02", "Commercial legal and contract review fees", [
        ("6120", d("18500.00")),
        ("1000", d("-18500.00")),
    ])
    # Corporate tax payments
    lb.post("2026-06-30", "TAX-PROV-2026-01", "First provisional corporate income tax payment", [
        ("2200", d("38200.00")),
        ("1000", d("-38200.00")),
    ])
    lb.post("2026-12-15", "TAX-PROV-2026-02", "Second provisional corporate income tax payment", [
        ("2200", d("34000.00")),
        ("1000", d("-34000.00")),
    ])

    # 5. Foreign exchange remeasurement entries (A18)
    lb.post("2026-06-30", "FX-2026-Q2", "Half-year FX remeasurement on export receivables", [
        ("6510", d("4600.00")),
        ("1100", d("-4600.00")),
    ])
    lb.post("2026-12-31", "FX-2026-Q4", "Year-end FX remeasurement on foreign balances", [
        ("6510", d("5100.00")),
        ("2000", d("-5100.00")),
    ])

    # 6. Year-end stocktake, fair-value, provisions, cut-off accruals & manual journals (ISA 240 JM!)
    lb.post("2026-12-31", "INV-YE-2026-01", "Year-end physical stocktake movement (raw, WIP, FG)", [
        ("1200", d("24000.00")),
        ("1210", d("9500.00")),
        ("1220", d("18500.00")),
        ("5040", d("-52000.00")),
    ])
    lb.post("2026-12-31", "INV-YE-2026-02", "Year-end slow-moving inventory obsolescence allowance top-up", [
        ("5040", d("4500.00")),
        ("1230", d("-4500.00")),
    ])
    lb.post("2026-12-31", "FV-IP-2026-01", "Investment property fair-value uplift per independent valuation", [
        ("1650", d("35000.00")),
        ("4200", d("-35000.00")),
    ])
    # Round-dollar manual year-end journals (ISA 240 management override testing triggers)
    lb.post("2026-12-31", "JNL-MAN-2026-01", "Manual YE Journal: Round-dollar executive bonus accrual", [
        ("6020", d("25000.00")),
        ("2010", d("-25000.00")),
    ])
    lb.post("2026-12-31", "JNL-MAN-2026-02", "Manual YE Journal: Round-dollar ECL reserve adjustment", [
        ("6170", d("15000.00")),
        ("1110", d("-15000.00")),
    ])
    lb.post("2026-12-31", "JNL-MAN-2026-03", "Manual YE Journal: Round-dollar legal contingency accrual", [
        ("6120", d("10000.00")),
        ("2010", d("-10000.00")),
    ])
    # Leave pay provision & audit fee accrual & deferred revenue adjustment
    lb.post("2026-12-31", "ACC-YE-2026-01", "Year-end leave pay provision recalculation", [
        ("6020", d("6400.00")),
        ("2110", d("-6400.00")),
    ])
    lb.post("2026-12-31", "ACC-YE-2026-02", "FY2026 audit fee accrual and cut-off utilities", [
        ("6120", d("29500.00")),
        ("6100", d("4200.00")),
        ("2010", d("-33700.00")),
    ])
    lb.post("2026-12-31", "ACC-YE-2026-03", "Annual maintenance contract invoiced in advance (FY2027)", [
        ("1100", d("18000.00")),
        ("2120", d("-18000.00")),
    ])
    # Current & deferred tax year-end entries
    lb.post("2026-12-31", "TAX-YE-2026-01", "FY2026 corporate income tax provision", [
        ("7000", d("92400.00")),
        ("2200", d("-92400.00")),
    ])
    lb.post("2026-12-31", "TAX-YE-2026-02", "FY2026 deferred tax temporary difference movement", [
        ("1800", d("7800.00")),
        ("7010", d("-7800.00")),
    ])
    # Petty cash count adjustment (tiny variance)
    lb.post("2026-12-31", "PET-YE-2026-01", "Year-end petty cash float increase for front desk", [
        ("1020", d("500.00")),
        ("1000", d("-500.00")),
    ])
    # Service contract prepayment cut-off deposit
    lb.post("2026-12-28", "DEP-CUT-2026-01", "Refundable customs bond deposit for FY2027 exports", [
        ("1120", d("6000.00")),
        ("1000", d("-6000.00")),
    ])
    # Additional service contract credit receipt
    lb.post("2026-12-30", "RCP-CUT-2026-01", "Unallocated advance receipt from Meridian Precision", [
        ("1000", d("4500.00")),
        ("1100", d("-4500.00")),
    ])

    return lb


def compute_tb_from_gl(rows: list[dict]) -> dict[str, dict[str, Decimal]]:
    totals: dict[str, dict[str, Decimal]] = {
        a.code: {"opening": Decimal("0.00"), "debit": Decimal("0.00"), "credit": Decimal("0.00"), "closing": Decimal("0.00")}
        for a in ACCOUNTS
    }
    for r in rows:
        t = totals[r["accountCode"]]
        if r["reference"].startswith("OPN-2026-001"):
            t["opening"] += r["balance"]
        t["debit"] += r["debit"]
        t["credit"] += r["credit"]
        t["closing"] += r["balance"]
    return totals


def build_customer_age_rows(target_total: Decimal) -> list[tuple[str, Decimal, Decimal, Decimal, Decimal, Decimal]]:
    """18 fictional corporate debtors tying EXACT to TB Trade Receivables Control (1100)."""
    # Weights / fixed realistic spread, last normal debtor adjusted for exact cent tie-out.
    base: list[tuple[str, Decimal, Decimal, Decimal, Decimal, Decimal]] = [
        ("Alder Industrial Systems Ltd",        d("32400.00"), d("14200.00"), d("0.00"),     d("0.00"),     d("0.00")),
        ("Beacon Manufacturing Group",          d("28100.00"), d("9400.00"),  d("3800.00"),  d("0.00"),     d("0.00")),
        ("Caldera Precision Tools Inc.",        d("22400.00"), d("7600.00"),  d("0.00"),     d("0.00"),     d("0.00")),
        ("Delta Automation Partners",           d("18900.00"), d("0.00"),     d("0.00"),     d("0.00"),     d("0.00")),
        ("Everest Hydraulics Corp.",            d("15200.00"), d("10800.00"), d("4600.00"),  d("0.00"),     d("0.00")),
        ("Fjord Maritime Engineering",          d("17600.00"), d("6100.00"),  d("0.00"),     d("0.00"),     d("0.00")),
        ("Granite Ridge Machinery",             d("12400.00"), d("4800.00"),  d("2400.00"),  d("0.00"),     d("0.00")),
        ("Halcyon Energy Solutions",            d("14200.00"), d("0.00"),     d("0.00"),     d("0.00"),     d("0.00")),
        ("Ironwood Assembly Works",             d("11200.00"), d("3900.00"),  d("2100.00"),  d("0.00"),     d("0.00")),
        ("Juniper Robotics Ltd",                d("9800.00"),  d("3100.00"),  d("0.00"),     d("0.00"),     d("0.00")),
        ("Keystone Fabricators PLC",            d("6400.00"),  d("5200.00"),  d("3400.00"),  d("8800.00"),  d("6200.00")),  # Overdue 90-120+
        ("Lumen Optics Manufacturing",          d("8600.00"),  d("2600.00"),  d("0.00"),     d("0.00"),     d("0.00")),
        ("Meridian Precision Components Inc.",  d("-4500.00"), d("0.00"),     d("0.00"),     d("0.00"),     d("0.00")),  # Unallocated advance receipt
        ("Northbridge Packaging Co.",           d("6900.00"),  d("3400.00"),  d("0.00"),     d("0.00"),     d("0.00")),
        ("Orion Control Valves Ltd",            d("5800.00"),  d("2400.00"),  d("1400.00"),  d("0.00"),     d("0.00")),
        ("Pacific Alloy Dynamics",              d("3200.00"),  d("4400.00"),  d("4800.00"),  d("7200.00"),  d("9400.00")),  # Overdue 90-120+
        ("Quartz Sensor Technologies",          d("5400.00"),  d("1800.00"),  d("0.00"),     d("0.00"),     d("0.00")),
        ("Redwood Conveyor Solutions",          d("4000.00"),  d("0.00"),     d("0.00"),     d("0.00"),     d("0.00")),  # Balancing row
    ]
    current_sum = sum((sum(r[1:]) for r in base), Decimal("0.00"))
    diff = target_total - current_sum
    name, c0, c30, c60, c90, c120 = base[-1]
    adjusted_c0 = c0 + diff
    if adjusted_c0 < Decimal("0.00"):
        raise ValueError(f"Unexpected negative adjustment on final debtor: {adjusted_c0}")
    base[-1] = (name, adjusted_c0, c30, c60, c90, c120)
    return base


def build_supplier_age_rows(target_positive_total: Decimal) -> list[tuple[str, Decimal, Decimal, Decimal, Decimal, Decimal]]:
    """14 fictional corporate suppliers tying EXACT to TB Trade Payables Control (2000, abs balance)."""
    base: list[tuple[str, Decimal, Decimal, Decimal, Decimal, Decimal]] = [
        ("Atlas Specialty Steels Ltd",          d("28400.00"), d("10200.00"), d("0.00"),    d("0.00"),    d("0.00")),
        ("Bridgewater Aluminum Corp.",          d("22600.00"), d("8800.00"),  d("2400.00"), d("0.00"),    d("0.00")),
        ("Cascade Fasteners & Hardware",        d("13200.00"), d("4600.00"),  d("0.00"),    d("0.00"),    d("0.00")),
        ("Driftwood CNC Tooling GmbH",          d("12400.00"), d("6200.00"),  d("3100.00"), d("5400.00"), d("0.00")), # Overdue 90+
        ("Eastport Global Freight Ltd",         d("10800.00"), d("3800.00"),  d("0.00"),    d("0.00"),    d("0.00")),
        ("FoundryTech Subcontracting",          d("15400.00"), d("5100.00"),  d("1900.00"), d("0.00"),    d("0.00")),
        ("Harborline Safety & Consumables",     d("7400.00"),  d("2400.00"),  d("0.00"),    d("0.00"),    d("0.00")),
        ("Integrity Surface Coatings",          d("6600.00"),  d("3200.00"),  d("1400.00"), d("0.00"),    d("0.00")),
        ("Kestrel Bearings & Seals",            d("5400.00"),  d("2100.00"),  d("0.00"),    d("0.00"),    d("0.00")),
        ("Metroline Packaging Rebates",         d("-2400.00"), d("0.00"),     d("0.00"),    d("0.00"),    d("0.00")), # Supplier credit note
        ("Northstar Industrial Packaging",      d("8400.00"),  d("3600.00"),  d("0.00"),    d("0.00"),    d("0.00")),
        ("Oakridge Power & Utilities",          d("4800.00"),  d("0.00"),     d("0.00"),    d("0.00"),    d("0.00")),
        ("Riverbend Logistics Customs",         d("3900.00"),  d("2800.00"),  d("3100.00"), d("4100.00"), d("2900.00")), # Overdue 90-120+
        ("Summit Cloud & Software Inc.",        d("3000.00"),  d("0.00"),     d("0.00"),    d("0.00"),    d("0.00")), # Balancing row
    ]
    current_sum = sum((sum(r[1:]) for r in base), Decimal("0.00"))
    diff = target_positive_total - current_sum
    name, c0, c30, c60, c90, c120 = base[-1]
    adjusted_c0 = c0 + diff
    if adjusted_c0 < Decimal("0.00"):
        raise ValueError(f"Unexpected negative adjustment on final supplier: {adjusted_c0}")
    base[-1] = (name, adjusted_c0, c30, c60, c90, c120)
    return base


def write_csv(path: Path, header: list[str], rows: Iterable[list]) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def _style_header(cell, fill_hex: str = "1E3A5F", text_hex: str = "FFFFFF") -> None:
    cell.fill = PatternFill("solid", fgColor=fill_hex)
    cell.font = Font(bold=True, color=text_hex, size=10)
    cell.alignment = Alignment(horizontal="center", vertical="center")


def write_plain_table_xlsx(path: Path, sheet_title: str, header: list[str], rows: list[list], money_cols: set[int]) -> None:
    """Write a formula-free XLSX import file (safe for stage-import validation)."""
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_title
    ws.append(header)
    for col_idx in range(1, len(header) + 1):
        _style_header(ws.cell(row=1, column=col_idx))
    for r_idx, row in enumerate(rows, start=2):
        for c_idx, val in enumerate(row, start=1):
            cell = ws.cell(row=r_idx, column=c_idx, value=float(val) if isinstance(val, Decimal) else val)
            if c_idx in money_cols:
                cell.number_format = "#,##0.00;(#,##0.00);\"-\""
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(header))}{len(rows)+1}"
    for c_idx, h in enumerate(header, start=1):
        width = max(len(str(h)) + 4, 14)
        if "Name" in h or "description" in h.lower():
            width = 44
        elif "reference" in h.lower():
            width = 20
        ws.column_dimensions[get_column_letter(c_idx)].width = width
    wb.save(path)


def write_age_analysis_xlsx_and_csv(
    xlsx_path: Path,
    csv_path: Path,
    title: str,
    entity_col_label: str,
    rows: list[tuple[str, Decimal, Decimal, Decimal, Decimal, Decimal]],
) -> None:
    """Exact required layout: Title row, Month Names row, Header row, Data rows, Total row."""
    months_row = ["", "dec", "nov", "oct", "sep", "aug & prior", "", ""]
    header_row = [entity_col_label, "Current", "30 days", "60 days", "90 days", "120 days", "Total", "Recast"]

    wb = Workbook()
    ws = wb.active
    ws.title = "Age Analysis"

    # Row 1: Title
    ws.cell(row=1, column=1, value=title).font = Font(bold=True, size=13, color="1E3A5F")
    ws.merge_cells("A1:H1")
    ws.row_dimensions[1].height = 24

    # Row 2: Month Names
    for c_idx, val in enumerate(months_row, start=1):
        cell = ws.cell(row=2, column=c_idx, value=val)
        cell.fill = PatternFill("solid", fgColor="E8EEF5")
        cell.font = Font(italic=True, bold=True, size=10, color="334E68")
        cell.alignment = Alignment(horizontal="center" if c_idx > 1 else "left")

    # Row 3: Header
    for c_idx, val in enumerate(header_row, start=1):
        _style_header(ws.cell(row=3, column=c_idx, value=val))

    thin = Side(style="thin", color="CBD5E1")
    double = Side(style="double", color="1E3A5F")
    border_data = Border(bottom=thin)
    border_total = Border(top=thin, bottom=double)

    # Data rows (starting row 4)
    csv_rows: list[list] = [
        [title, "", "", "", "", "", "", ""],
        months_row,
        header_row,
    ]
    col_sums = [Decimal("0.00")] * 5

    for idx, (name, c0, c30, c60, c90, c120) in enumerate(rows):
        r = 4 + idx
        vals = [c0, c30, c60, c90, c120]
        row_total = sum(vals, Decimal("0.00"))
        for i in range(5):
            col_sums[i] += vals[i]

        ws.cell(row=r, column=1, value=name).border = border_data
        for i, v in enumerate(vals):
            cell = ws.cell(row=r, column=2 + i, value=float(v))
            cell.number_format = "#,##0.00;(#,##0.00);\"-\""
            cell.border = border_data
        tot_cell = ws.cell(row=r, column=7, value=f"=SUM(B{r}:F{r})")
        tot_cell.number_format = "#,##0.00;(#,##0.00);\"-\""
        tot_cell.font = Font(bold=True)
        tot_cell.border = border_data
        rec_cell = ws.cell(row=r, column=8, value=f"=G{r}-SUM(B{r}:F{r})")
        rec_cell.number_format = "#,##0.00;(#,##0.00);\"-\""
        rec_cell.border = border_data

        csv_rows.append([
            name,
            f"{c0:.2f}", f"{c30:.2f}", f"{c60:.2f}", f"{c90:.2f}", f"{c120:.2f}",
            f"{row_total:.2f}", "0.00",
        ])

    # Final Total row
    tr = 4 + len(rows)
    ws.cell(row=tr, column=1, value="Total").font = Font(bold=True)
    ws.cell(row=tr, column=1).border = border_total
    ws.cell(row=tr, column=1).fill = PatternFill("solid", fgColor="F1F5F9")
    for c_idx in range(2, 9):
        col = get_column_letter(c_idx)
        cell = ws.cell(row=tr, column=c_idx, value=f"=SUM({col}4:{col}{tr-1})")
        cell.number_format = "#,##0.00;(#,##0.00);\"-\""
        cell.font = Font(bold=True)
        cell.border = border_total
        cell.fill = PatternFill("solid", fgColor="F1F5F9")

    grand_total = sum(col_sums, Decimal("0.00"))
    csv_rows.append([
        "Total",
        *[f"{s:.2f}" for s in col_sums],
        f"{grand_total:.2f}", "0.00",
    ])

    ws.freeze_panes = "B4"
    ws.column_dimensions["A"].width = 38
    for col in ("B", "C", "D", "E", "F", "G", "H"):
        ws.column_dimensions[col].width = 15

    wb.save(xlsx_path)
    with csv_path.open("w", encoding="utf-8", newline="") as f:
        csv.writer(f).writerows(csv_rows)


def check_hygiene(fixture_dir: Path) -> None:
    scanner = fixture_dir.parent.parent / "tools" / "hygiene-check.mjs"
    if scanner.exists() and shutil.which("node"):
        res = subprocess.run(
            ["node", str(scanner), "--dir", str(fixture_dir)],
            capture_output=True, text=True, check=False,
        )
        if res.returncode != 0:
            raise AssertionError(f"Hygiene check failed:\n{res.stdout}\n{res.stderr}")


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Verify FY2025 Prior Trial Balance
    py_net = sum((a.py_balance for a in ACCOUNTS), Decimal("0.00"))
    assert py_net == Decimal("0.00"), f"PY TB does not balance: {py_net}"
    py_dr = sum((a.py_balance for a in ACCOUNTS if a.py_balance > 0), Decimal("0.00"))
    py_cr = sum((-a.py_balance for a in ACCOUNTS if a.py_balance < 0), Decimal("0.00"))
    py_pnl = sum((a.py_balance for a in ACCOUNTS if a.statement == "IS"), Decimal("0.00"))

    # 2. Build & verify FY2026 General Ledger
    lb = build_fy2026_ledger()
    gl_rows = lb.rows
    gl_dr = sum((r["debit"] for r in gl_rows), Decimal("0.00"))
    gl_cr = sum((r["credit"] for r in gl_rows), Decimal("0.00"))
    assert gl_dr == gl_cr, f"GL unbalanced: Dr={gl_dr} Cr={gl_cr}"

    tb_totals = compute_tb_from_gl(gl_rows)
    cy_net = sum((t["closing"] for t in tb_totals.values()), Decimal("0.00"))
    assert cy_net == Decimal("0.00"), f"CY TB does not balance: {cy_net}"

    # Verify every TB account has GL postings & opening + movement == closing
    for a in ACCOUNTS:
        t = tb_totals[a.code]
        acct_gl_rows = [r for r in gl_rows if r["accountCode"] == a.code]
        assert acct_gl_rows, f"Account {a.code} ({a.name}) has zero GL rows!"
        movement = sum((r["balance"] for r in acct_gl_rows if not r["reference"].startswith("OPN-2026-001")), Decimal("0.00"))
        assert t["opening"] + movement == t["closing"], f"Rollforward mismatch on {a.code}"
        expected_open = Decimal("0.00") if a.statement == "IS" else (a.py_balance + (py_pnl if a.code == "3100" else Decimal("0.00")))
        assert t["opening"] == expected_open, f"Opening mismatch on {a.code}: {t['opening']} != {expected_open}"

    # Verify every canonical area A01-A27 + 700/720/750 is represented
    covered_areas = {area for a in ACCOUNTS for area in a.areas}
    required_areas = {f"A{i:02d}" for i in range(1, 28)} | {"700", "720", "750"}
    missing = sorted(required_areas - covered_areas)
    assert not missing, f"Missing audit area coverage: {missing}"

    # 3. Write trial-balance.csv & .xlsx (formula-free for stage-import)
    tb_header = ["accountCode", "accountName", "opening", "debit", "credit", "balance", "period", "currency"]
    tb_csv_rows = []
    tb_xlsx_rows = []
    cy_tb_dr = Decimal("0.00")
    cy_tb_cr = Decimal("0.00")
    for a in ACCOUNTS:
        t = tb_totals[a.code]
        bal = t["closing"]
        dr = bal if bal > 0 else Decimal("0.00")
        cr = -bal if bal < 0 else Decimal("0.00")
        cy_tb_dr += dr
        cy_tb_cr += cr
        tb_csv_rows.append([a.code, a.name, f"{t['opening']:.2f}", f"{dr:.2f}", f"{cr:.2f}", f"{bal:.2f}", "FY2026", "USD"])
        tb_xlsx_rows.append([a.code, a.name, t["opening"], dr, cr, bal, "FY2026", "USD"])
    assert cy_tb_dr == cy_tb_cr

    write_csv(OUT_DIR / "trial-balance.csv", tb_header, tb_csv_rows)
    write_plain_table_xlsx(OUT_DIR / "trial-balance.xlsx", "Trial Balance FY2026", tb_header, tb_xlsx_rows, {3, 4, 5, 6})

    # 4. Write prior-trial-balance.csv
    py_header = ["accountCode", "accountName", "debit", "credit", "balance", "period", "currency"]
    py_rows = []
    for a in ACCOUNTS:
        bal = a.py_balance
        dr = bal if bal > 0 else Decimal("0.00")
        cr = -bal if bal < 0 else Decimal("0.00")
        py_rows.append([a.code, a.name, f"{dr:.2f}", f"{cr:.2f}", f"{bal:.2f}", "FY2025", "USD"])
    write_csv(OUT_DIR / "prior-trial-balance.csv", py_header, py_rows)

    # 5. Write general-ledger.csv & .xlsx (formula-free for stage-import)
    gl_header = ["date", "reference", "accountCode", "accountName", "description", "debit", "credit", "period", "currency"]
    gl_csv_rows = [
        [r["date"], r["reference"], r["accountCode"], r["accountName"], r["description"],
         f"{r['debit']:.2f}", f"{r['credit']:.2f}", r["period"], r["currency"]]
        for r in gl_rows
    ]
    gl_xlsx_rows = [
        [r["date"], r["reference"], r["accountCode"], r["accountName"], r["description"],
         r["debit"], r["credit"], r["period"], r["currency"]]
        for r in gl_rows
    ]
    write_csv(OUT_DIR / "general-ledger.csv", gl_header, gl_csv_rows)
    write_plain_table_xlsx(OUT_DIR / "general-ledger.xlsx", "General Ledger FY2026", gl_header, gl_xlsx_rows, {6, 7})

    # 6. Customer Age Analysis (exact required format) tying EXACT to TB 1100
    ar_control = tb_totals["1100"]["closing"]
    cust_rows = build_customer_age_rows(ar_control)
    cust_total = sum((sum(r[1:]) for r in cust_rows), Decimal("0.00"))
    assert cust_total == ar_control, f"Customer age {cust_total} != TB 1100 {ar_control}"
    write_age_analysis_xlsx_and_csv(
        OUT_DIR / "customer-age-analysis.xlsx",
        OUT_DIR / "customer-age-analysis.csv",
        "Apex Widgets Ltd — Customer Age Analysis (as at 31 December 2026)",
        "Debtor",
        cust_rows,
    )

    # 7. Supplier Age Analysis tying EXACT to TB 2000 (abs)
    ap_control_cr = -tb_totals["2000"]["closing"]
    supp_rows = build_supplier_age_rows(ap_control_cr)
    supp_total = sum((sum(r[1:]) for r in supp_rows), Decimal("0.00"))
    assert supp_total == ap_control_cr, f"Supplier age {supp_total} != TB 2000 {ap_control_cr}"
    write_age_analysis_xlsx_and_csv(
        OUT_DIR / "supplier-age-analysis.xlsx",
        OUT_DIR / "supplier-age-analysis.csv",
        "Apex Widgets Ltd — Supplier Age Analysis (as at 31 December 2026)",
        "Supplier",
        supp_rows,
    )

    # 8. Statement & category summary
    cat_totals: dict[str, Decimal] = defaultdict(Decimal)
    area_totals: dict[str, Decimal] = defaultdict(Decimal)
    for a in ACCOUNTS:
        cat_totals[a.category] += tb_totals[a.code]["closing"]
        for ar in a.areas:
            area_totals[ar] += tb_totals[a.code]["closing"]

    rev_total = -cat_totals["Revenue"]
    cos_total = cat_totals["COS"]
    gross_profit = rev_total - cos_total
    other_inc_total = -cat_totals["OtherIncome"]
    employee_total = cat_totals["Employee"]
    opex_total = cat_totals["Opex"]
    finance_total = cat_totals["Finance"]
    tax_total = cat_totals["Tax"]
    profit_after_tax = gross_profit + other_inc_total - employee_total - opex_total - finance_total - tax_total
    total_assets = cat_totals["Asset"]
    total_liabilities = -cat_totals["Liability"]
    opening_equity = -cat_totals["Equity"]
    closing_equity = opening_equity + profit_after_tax
    assert total_assets == total_liabilities + closing_equity, "Balance sheet equation mismatch!"

    summary = {
        "fixtureId": "apex-widgets-full-fy2026",
        "synthetic": True,
        "entityName": "Apex Widgets Ltd",
        "yearEnd": "2026-12-31",
        "period": "FY2026",
        "priorPeriod": "FY2025",
        "currency": "USD",
        "currencySymbol": "$",
        "reportingFramework": "IFRS for SMEs",
        "referenceScheme": "international",
        "counts": {
            "accounts": len(ACCOUNTS),
            "generalLedgerLines": len(gl_rows),
            "journalEntries": lb.journal_count,
            "customers": len(cust_rows),
            "suppliers": len(supp_rows),
            "coveredAuditAreas": len(covered_areas),
        },
        "coveredAreas": sorted(covered_areas),
        "files": [
            "generate_full_fixture.py",
            "trial-balance.csv",
            "trial-balance.xlsx",
            "prior-trial-balance.csv",
            "general-ledger.csv",
            "general-ledger.xlsx",
            "customer-age-analysis.xlsx",
            "customer-age-analysis.csv",
            "supplier-age-analysis.xlsx",
            "supplier-age-analysis.csv",
            "fixture-summary.json",
        ],
        "statementSummaryFY2026": {
            "revenue": f"{rev_total:.2f}",
            "costOfSales": f"{cos_total:.2f}",
            "grossProfit": f"{gross_profit:.2f}",
            "otherAndInvestmentIncome": f"{other_inc_total:.2f}",
            "employeeCosts": f"{employee_total:.2f}",
            "operatingExpenses": f"{opex_total:.2f}",
            "financeCosts": f"{finance_total:.2f}",
            "incomeTaxExpense": f"{tax_total:.2f}",
            "profitAfterTax": f"{profit_after_tax:.2f}",
            "totalAssets": f"{total_assets:.2f}",
            "totalLiabilities": f"{total_liabilities:.2f}",
            "openingEquity": f"{opening_equity:.2f}",
            "closingEquity": f"{closing_equity:.2f}",
            "tradeReceivablesControl": f"{ar_control:.2f}",
            "tradePayablesControl": f"{ap_control_cr:.2f}",
        },
        "tieOutChecks": {
            "cyTrialBalanceNet": f"{cy_net:.2f}",
            "cyTrialBalanceDebits": f"{cy_tb_dr:.2f}",
            "cyTrialBalanceCredits": f"{cy_tb_cr:.2f}",
            "pyTrialBalanceNet": f"{py_net:.2f}",
            "pyTrialBalanceDebits": f"{py_dr:.2f}",
            "pyTrialBalanceCredits": f"{py_cr:.2f}",
            "pyProfitRolledToOpeningRE": f"{-py_pnl:.2f}",
            "glTotalDebits": f"{gl_dr:.2f}",
            "glTotalCredits": f"{gl_cr:.2f}",
            "glVariance": f"{(gl_dr - gl_cr):.2f}",
            "allAccountsHaveGLPostings": True,
            "allAccountsOpeningPlusMovementEqualsClosing": True,
            "customerAgeTotal": f"{cust_total:.2f}",
            "customerAgeVarianceToTB1100": f"{(cust_total - ar_control):.2f}",
            "supplierAgeTotal": f"{supp_total:.2f}",
            "supplierAgeVarianceToTB2000": f"{(supp_total - ap_control_cr):.2f}",
            "balanceSheetEquationVariance": f"{(total_assets - (total_liabilities + closing_equity)):.2f}",
        },
        "auditHighlights": [
            "3 round-dollar manual year-end journals (JNL-MAN-2026-01..03) for ISA 240 JM testing.",
            "3 high-value key items above typical PM (CAP-PPE-2026-01 $185,000, PUR-KEY-2026-01 $120,000, INV-KEY-2026-01 $95,000).",
            "PPE disposal with gain (DIS-PPE-2026-01), intangible software addition ($42,000), and investment property FV uplift ($35,000).",
            "Related-party group loan activity (Apex Logistics Ltd, 1760) and counterparty loan interest (Harborview Holdings, 1770).",
            "2 overdue 90-120+ day customers + 1 unallocated customer advance receipt (-$4,500.00).",
            "2 overdue 90-120+ day suppliers + 1 supplier credit note (-$2,400.00).",
            "FX remeasurement losses (FX-2026-Q2, FX-2026-Q4) and full monthly VAT/GST + PAYE cycles.",
        ],
    }

    (OUT_DIR / "fixture-summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    check_hygiene(OUT_DIR)

    print(json.dumps({
        "status": "OK",
        "accounts": len(ACCOUNTS),
        "glLines": len(gl_rows),
        "journals": lb.journal_count,
        "customers": len(cust_rows),
        "suppliers": len(supp_rows),
        "revenue": f"{rev_total:.2f}",
        "profitAfterTax": f"{profit_after_tax:.2f}",
        "totalAssets": f"{total_assets:.2f}",
        "arControl": f"{ar_control:.2f}",
        "apControl": f"{ap_control_cr:.2f}",
        "cyTbNet": f"{cy_net:.2f}",
        "pyTbNet": f"{py_net:.2f}",
        "glDiff": f"{(gl_dr - gl_cr):.2f}",
    }, indent=2))


if __name__ == "__main__":
    main()
