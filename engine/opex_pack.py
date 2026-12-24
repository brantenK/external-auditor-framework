"""Build a draft OPEX occurrence paper from scoped TB and GL exports."""

from collections import defaultdict
import csv
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import hashlib
from io import BytesIO, StringIO
import json
from pathlib import Path
import secrets

from xlstyle import BOX, NUM, font, header
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, PatternFill
from openpyxl.utils import get_column_letter


SECTION = "OPEX"
SCOPE_FILE = "OPEX-scope.json"
WORKBOOK = "Operating expenses - Draft.xlsx"
RESULT = "selection.json"
GL_FIELDS = ("Account_Code", "Date", "Supplier", "Reference", "Type", "Debit", "Credit")
TB_FIELDS = ("Account_Code", "Account_Name", "Balance")


def input_file(folder, name):
    if not isinstance(name, str) or Path(name).name != name or ":" in name:
        raise ValueError("Use a source filename directly inside 01_Source_Data.")
    path = folder / name
    if path.is_symlink() or path.resolve().parent != folder.resolve() or not path.is_file():
        raise ValueError(f"Source file unavailable inside 01_Source_Data: {name}")
    return path


def reject_formula(value, location):
    if isinstance(value, str) and value.lstrip().startswith("="):
        raise ValueError(
            f"{location} contains a formula. Export the trial balance and general ledger as numeric values."
        )


def money(value, location, blank=False):
    if blank and value in (None, ""):
        return Decimal("0.00")
    try:
        result = Decimal(str(value))
        if not result.is_finite() or result != result.quantize(Decimal(".01")):
            raise ValueError(f"Expected a finite amount in cents at {location}.")
        return result
    except InvalidOperation as error:
        raise ValueError(f"Invalid amount at {location}.") from error


def source_date(value, location):
    try:
        return value.date() if isinstance(value, datetime) else date.fromisoformat(str(value))
    except ValueError as error:
        raise ValueError(f"Use an ISO date or Excel date at {location}.") from error


def records(folder, specification, fields, client, year_end, hashes):
    name = specification["file"]
    path = input_file(folder, name)
    payload = path.read_bytes()
    hashes[name] = hashlib.sha256(payload).hexdigest()
    if path.suffix.lower() == ".csv":
        location = name
        stream = csv.reader(StringIO(payload.decode("utf-8-sig"), newline=""), strict=True)

        def numbered():
            while True:
                start = stream.line_num + 1
                row = next(stream, None)
                if row is None:
                    return
                yield start, row
    elif path.suffix.lower() == ".xlsx":
        sheet = specification["sheet"]
        location = f"{name} / {sheet}"

        def numbered():
            book = load_workbook(BytesIO(payload), read_only=True, data_only=False)
            try:
                for number, cells in enumerate(book[sheet].iter_rows(), 1):
                    yield number, [cell.value for cell in cells]
            finally:
                book.close()
    else:
        raise ValueError("Use a CSV or XLSX source export.")

    rows = numbered()
    try:
        for key, expected in (("Entity", client), ("Year end", year_end)):
            number, row = next(rows, (0, []))
            for cell in row:
                reject_formula(cell, f"{location}, row {number}")
            value = row[1] if len(row) >= 2 else None
            if key == "Year end" and value is not None:
                value = source_date(value, f"{location}, row {number}").isoformat()
            if not row or row[0] != key or value != expected:
                raise ValueError(f"{location} does not match the engagement {key.lower()}.")
        heading_number, headings = next(rows, (0, []))
        for cell in headings:
            reject_formula(cell, f"{location}, row {heading_number}")
        if any(headings.count(field) != 1 for field in fields):
            raise ValueError(f"{location} must supply exactly one of each {', '.join(fields)}.")
        columns = {field: headings.index(field) for field in fields}
        for number, row in rows:
            for cell in row:
                reject_formula(cell, f"{location}, row {number}")
            if all(cell in (None, "") for cell in row):
                continue
            values = {field: row[index] if index < len(row) else None for field, index in columns.items()}
            yield number, f"{location}, row {number}", values
    finally:
        rows.close()


def approved_scope(folder, eng):
    source = input_file(folder, SCOPE_FILE).read_bytes()
    scope = json.loads(source.decode("utf-8-sig"))
    accounts = scope["accounts"]
    if (not isinstance(accounts, list) or not accounts
            or any(not isinstance(code, str) or not code.strip() for code in accounts)
            or len(set(accounts)) != len(accounts)):
        raise ValueError("Supply a unique, nonempty list of approved lead-sheet account codes.")
    start = source_date(scope["periodStart"], SCOPE_FILE)
    end = source_date(eng["yearEnd"], "engagement setup")
    if (scope.get("entity") != eng["clientName"] or scope.get("yearEnd") != end.isoformat()
            or start > end or scope.get("openingBasis") != "Nominal accounts reset at period start"):
        raise ValueError("The scope must confirm the entity, fiscal period and zero opening basis for these expense accounts.")
    if not scope.get("leadReference", "").strip() or not scope.get("sampleBasis", "").strip():
        raise ValueError("Record the approved lead-sheet reference and sample size basis.")
    n = scope.get("sampleSize")
    if type(n) is not int or n < 1:
        raise ValueError("Record an approved positive residual sample size.")
    return scope, start, end, {SCOPE_FILE: hashlib.sha256(source).hexdigest()}


def reconcile(folder, eng, scope, start, end, hashes):
    accounts = set(scope["accounts"])
    tb = {}
    for _, location, row in records(folder, scope["tb"], TB_FIELDS, eng["clientName"], end.isoformat(), hashes):
        code = str(row["Account_Code"]).strip()
        if code not in accounts:
            continue
        if code in tb:
            raise ValueError(f"Duplicate TB account {code} at {location}.")
        tb[code] = (str(row["Account_Name"] or ""), money(row["Balance"], location), location)
    groups, movement = defaultdict(list), defaultdict(lambda: Decimal("0"))
    for number, location, row in records(folder, scope["gl"], GL_FIELDS, eng["clientName"], end.isoformat(), hashes):
        code = str(row["Account_Code"]).strip()
        if code not in accounts:
            continue
        when = source_date(row["Date"], location)
        debit, credit = (money(row[field], location, blank=True) for field in ("Debit", "Credit"))
        if not start <= when <= end or min(debit, credit) < 0 or (debit and credit):
            raise ValueError(f"Invalid posting period or debit and credit at {location}.")
        net = debit - credit
        movement[code] += net
        groups[code].append({"account": code, "date": when.strftime("%d/%m/%Y"), "supplier": str(row["Supplier"] or ""),
                             "reference": str(row["Reference"] or ""), "type": str(row["Type"] or ""),
                             "amount": float(net), "sourceRow": number, "sourceLocation": location})
    missing = accounts - tb.keys()
    if missing:
        raise ValueError("Scoped accounts missing in the trial balance: " + ", ".join(sorted(missing)))
    recons = []
    for code in scope["accounts"]:
        name, balance, location = tb[code]
        variance = movement[code] - balance
        if variance:
            raise ValueError(f"TB-to-GL difference for {code}: {variance:.2f}. Resolve it before sampling.")
        recons.append({"section": SECTION, "accountCode": code, "accountName": name, "tbBalance": float(balance),
                       "glOpening": 0, "glMovement": float(movement[code]), "glClosing": float(movement[code]),
                       "variance": 0, "status": "Agreed", "sourceRef": f"{location}; {scope['gl']['file']}"})
    return recons, groups


def select(scope, groups, performance_materiality):
    rows = sorted((row for code in scope["accounts"] for row in groups[code]), key=lambda row: row["sourceRow"])
    material, remaining, excluded = [], [], []
    for row in rows:
        amount = money(row["amount"], row["sourceLocation"])
        if abs(amount) > performance_materiality:
            material.append(row)
        elif row["type"].strip().casefold() == "tax invoice" and amount > 0:
            if not row["reference"] or not row["supplier"]:
                raise ValueError(f"Invoice reference and supplier are required at {row['sourceLocation']}.")
            remaining.append(row)
        else:
            excluded.append(row)
    population = len(remaining)
    n = population if population <= 15 else min(scope["sampleSize"], population)
    interval = population // n if n else 0
    start = secrets.randbelow(interval) + 1 if interval else 0
    positions = range(start, start + n * interval, interval) if interval else []
    picked = [(row, "Material item") for row in material]
    picked.extend((remaining[position - 1], "100% residual" if n == population else "Systematic") for position in positions)
    samples = [dict(row, section=SECTION, sampleId=f"OPEX-{index:03d}", stratum=stratum, description=row["supplier"],
                    stage="Selected", evidenceRef="", result="Pending evidence")
               for index, (row, stratum) in enumerate(picked, 1)]
    stats = {"N": population, "n": n, "k": interval, "r": start, "positions": list(positions),
             "materialCount": len(material), "excludedCount": len(excluded)}
    return samples, excluded, stats


def literal(cell, value):
    cell.value = value
    if isinstance(value, str):
        cell.data_type = "s"


def write_rows(sheet, at, labels, rows, numeric=()):
    header(sheet, at, list(labels))
    for index, values in enumerate(rows, at + 1):
        for column, value in enumerate(values, 1):
            cell = sheet.cell(index, column)
            literal(cell, value)
            cell.font, cell.border = font(), BOX
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            if column in numeric:
                cell.number_format = NUM
    for column, label in enumerate(labels, 1):
        sheet.column_dimensions[get_column_letter(column)].width = max(15, min(32, len(label) + 8))


def write_workbook(path, eng, scope, recons, samples, excluded, stats, coverage):
    book = Workbook()
    work = book.active
    work.title = "Occurrence"
    analytical = book.create_sheet("Analytical")
    audit_trail = book.create_sheet("Selection trail")
    for sheet in book.worksheets:
        for row, label, value in (
            (1, "DRAFT · Operating expenses", SECTION),
            (2, "Entity", eng["clientName"]),
            (3, "Year end", eng["yearEnd"]),
            (4, "Performance materiality", float(eng["materiality"]["pm"])),
            (5, "Clearly trivial", float(eng["materiality"]["ct"])),
            (6, "Prepared by / date", f"External Audit Preparer · {date.today().isoformat()}"),
            (7, "Performed by / date", ""),
            (8, "First review / date", ""),
            (9, "Final review / date", ""),
            (10, "Overall materiality", float(eng["materiality"]["om"])),
        ):
            sheet.cell(row, 1, label).font = font(True)
            literal(sheet.cell(row, 2), value)
            sheet.cell(row, 2).font = font()
        sheet.column_dimensions["A"].width = 32
        sheet.column_dimensions["B"].width = 27
    work["A11"] = "Objective"
    work["B11"] = "Test occurrence, accuracy and classification of operating expenses."
    work["A12"] = "Audit risk"
    work["B12"] = "Unsupported, inaccurate or misclassified expenses."
    work["A14"] = "Procedures"
    for row, instruction in enumerate((
        "1. Agree the scoped expense accounts to the Analytical sheet.",
        "2. Vouch selected lines to invoices and payment evidence. Recalculate indirect tax and casts.",
        "3. Confirm the entity, expense classification and whether items are capital in nature.",
    ), 15):
        literal(work.cell(row, 2), instruction)
    work["A19"] = "Selection and exceptions"
    work["B19"] = "Selection trail records the parameters and excluded items."
    work["H21"] = "Per supporting documents"
    work["P21"] = "Work done"
    work.merge_cells("H21:N21")
    work.merge_cells("P21:U21")
    headings = ("Account", "Date", "Counterparty", "Reference", "Type", "Net", "",
                "Date", "Invoice number", "Supplier", "Description", "Amount excl VAT", "VAT",
                "Amount incl VAT", "", "VAT treated correctly", "Recalculate VAT", "Invoice casts",
                "Capital in nature", "In name of company", "Classification correct")
    detail = ([row[field] for field in ("account", "date", "supplier", "reference", "type", "amount")] + [None] * 15
              for row in samples)
    write_rows(work, 22, headings, detail, (6,))
    for column in ("G", "O"):
        work[f"{column}22"].fill = PatternFill()
        for row in range(22, 23 + len(samples)):
            work[f"{column}{row}"].border = type(BOX)()
    end = 24 + len(samples)
    work.cell(end, 1, "Conclusion")
    work.cell(end, 2, "Documentary testing and the audit conclusion remain outstanding.")
    analytical["A11"] = "Lead-sheet reference"
    literal(analytical["B11"], scope["leadReference"])
    analytical["A12"] = "Opening basis"
    literal(analytical["B12"], scope["openingBasis"])
    write_rows(analytical, 14, ("Account", "Description", "TB closing", "GL opening", "GL movement",
                                 "GL closing", "Variance", "Source"),
               ([row["accountCode"], row["accountName"], row["tbBalance"], row["glOpening"],
                 row["glMovement"], None, None, row["sourceRef"]] for row in recons), (3, 4, 5, 6, 7))
    for row in range(15, 15 + len(recons)):
        analytical.cell(row, 6, f"=D{row}+E{row}")
        analytical.cell(row, 7, f"=F{row}-C{row}")
    total = 15 + len(recons)
    analytical.cell(total, 2, "Total")
    for column in range(3, 8):
        letter = get_column_letter(column)
        analytical.cell(total, column, f"=SUM({letter}15:{letter}{total - 1})").number_format = NUM
    audit_trail["A11"] = "Sample size basis"
    literal(audit_trail["B11"], scope["sampleBasis"])
    audit_trail["A12"] = "Systematic selection"
    audit_trail["B12"] = f"N={stats['N']}; n={stats['n']}; k={stats['k']}; r={stats['r']} (secrets.randbelow when applicable)"
    audit_trail["A13"] = "Selected positions"
    audit_trail["B13"] = ", ".join(map(str, stats["positions"])) or "None"
    audit_trail["A14"] = "Population order"
    audit_trail["B14"] = "Original GL row order after scoped exclusions."
    write_rows(audit_trail, 16, ("Sample", "Account", "Reference", "Classification", "Source location", "Amount", "Gross selected"),
               ([row["sampleId"], row["account"], row["reference"], row["stratum"], row["sourceLocation"], row["amount"], None]
                for row in samples), (6, 7))
    for row in range(17, 17 + len(samples)):
        audit_trail.cell(row, 7, f"=ABS(F{row})")
    write_rows(audit_trail, 19 + len(samples), ("Excluded item", "Account", "Reference", "Source type", "Source location", "Amount"),
               (["Separate review", row["account"], row["reference"], row["type"], row["sourceLocation"], row["amount"]]
                for row in excluded), (6,))
    coverage_row = 22 + len(samples) + len(excluded)
    audit_trail.cell(coverage_row, 1, "Selection coverage · Gross GL postings")
    audit_trail.cell(coverage_row + 1, 1, "Selection coverage describes the items picked. Evidence testing remains outstanding.")
    write_rows(audit_trail, coverage_row + 3, ("Account", "GL gross", "Selected gross", "Coverage", "Selected items"),
               ([row["account"], row["grossGL"], None, None, None] for row in coverage), (2, 3))
    for row in range(coverage_row + 4, coverage_row + 4 + len(coverage)):
        audit_trail.cell(row, 3, f"=SUMIF(B17:B{16 + len(samples)},A{row},G17:G{16 + len(samples)})")
        audit_trail.cell(row, 4, f'=IF(B{row}=0,"",C{row}/B{row})').number_format = "0.0%"
        audit_trail.cell(row, 5, f"=COUNTIF(B17:B{16 + len(samples)},A{row})")
    book.create_sheet("Legends")["A1"] = "No vouching marks recorded. Evidence testing is outstanding."
    book.save(path)


def prepare(child, eng, destination):
    folder = child / "01_Source_Data"
    if folder.resolve().parent != child.resolve():
        raise ValueError("The source directory must be inside the engagement.")
    scope, start, end, hashes = approved_scope(folder, eng)
    recons, groups = reconcile(folder, eng, scope, start, end, hashes)
    samples, excluded, stats = select(scope, groups, money(eng["materiality"]["pm"], "confirmed performance materiality"))
    if not samples:
        raise ValueError("No occurrence items qualify in the approved scope.")
    coverage = [{"account": code,
                 "grossGL": float(sum(abs(money(row["amount"], row["sourceLocation"])) for row in groups[code]))}
                for code in scope["accounts"]]
    destination.mkdir()
    workbook = destination / WORKBOOK
    write_workbook(workbook, eng, scope, recons, samples, excluded, stats, coverage)
    for name, expected in hashes.items():
        if hashlib.sha256(input_file(folder, name).read_bytes()).hexdigest() != expected:
            raise ValueError("A source file changed during preparation. Review it before trying again.")
    result = {"sources": hashes, "materiality": eng["materiality"], "stats": stats, "coverage": coverage,
              "recons": recons, "samples": samples, "excluded": excluded,
              "workbookSha256": hashlib.sha256(workbook.read_bytes()).hexdigest()}
    (destination / RESULT).write_text(json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8")
    return result
