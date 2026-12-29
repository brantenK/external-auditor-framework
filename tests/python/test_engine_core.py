"""Core unit & integration tests for External Auditor Framework Python engine."""
from __future__ import annotations

import csv
import json
import os
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_DIR = REPO_ROOT / "engine"
FIXTURE_DIR = REPO_ROOT / "examples" / "apex-widgets-fy2026"

if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import audit_engine as ae  # noqa: E402


def _run_engine_cli(root: Path, *args: str, stdin_text: str | None = None) -> subprocess.CompletedProcess[str]:
    cmd = [sys.executable, str(ENGINE_DIR / "audit_engine.py"), "--root", str(root), "--error-format", "json", *args]
    env = os.environ.copy()
    env["EAF_DATA"] = str(root)
    return subprocess.run(
        cmd,
        input=stdin_text,
        capture_output=True,
        text=True,
        env=env,
        cwd=str(REPO_ROOT),
        timeout=30,
    )


def _read_live_records(root: Path) -> list[dict]:
    live_file = root / "_engine" / "live.ndjson"
    if not live_file.exists():
        return []
    return [json.loads(line) for line in live_file.read_text(encoding="utf-8").splitlines() if line.strip()]


def _init_apex(root: Path, *, short: str = "ApexWidgets", fy: str = "2026", initials: str = "JD") -> tuple[str, Path]:
    ae.use_root(root)
    if initials:
        ae.set_preferences({"patch": {
            "firmName": "Northwind Assurance LLP",
            "firmId": "northwind",
            "defaultReferenceScheme": "international",
            "currency": "USD",
            "currencySymbol": "$",
            "indirectTaxLabel": "VAT/GST",
            "indirectTaxRate": 15,
            "reportingFramework": "IFRS for SMEs",
            "preparerName": "Jane Doe",
            "preparerInitials": initials,
            "journalPrefix": f"{initials} - ",
            "priorClientTerms": ["OldClientCo"],
        }})
    res = ae.init_engagement(type("Args", (), {
        "client_name": "Apex Widgets Ltd",
        "short_name": short,
        "fy": fy,
        "year_end": "2026-12-31",
        "framework": "IFRS for SMEs",
        "currency": "USD",
        "reference_scheme": "international",
        "jurisdiction_profile": "international",
        "reviewer": "",
        "caseware_path": "",
        "py_notes": "",
        "om": "",
        "pm": "",
        "ct": "",
    })())
    folder = res["folderName"]
    return folder, root / folder


class EngineCoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="eaf-py-core-")
        self.root = Path(self._tmp.name)
        ae.use_root(self.root)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_canonical_paths_and_clean_preferences(self) -> None:
        self.assertEqual(ae.LIVE_FILE.resolve(), (self.root / "_engine" / "live.ndjson").resolve())
        self.assertEqual(ae.PREFS_FILE.resolve(), (self.root / "_preferences" / "firm-preferences.json").resolve())
        self.assertNotIn("gen" + "esis", str(ae.PREFS_FILE).lower())
        prefs = ae.default_preferences()
        self.assertEqual(prefs.get("currency"), "USD")
        self.assertEqual(prefs.get("currencySymbol"), "$")
        self.assertEqual(prefs.get("defaultReferenceScheme"), "international")
        self.assertEqual(prefs.get("priorClientTerms"), [])
        self.assertNotIn("brant" + "en", json.dumps(ae.ROLE_ACTOR).lower())
        self.assertIn("partner", ae.ROLE_ACTOR)

    def test_is_junction_helper_is_safe(self) -> None:
        self.assertTrue(hasattr(ae, "_is_junction"))
        self.assertFalse(ae._is_junction(self.root))

    def test_init_and_live_ndjson_auto_sync_via_cli(self) -> None:
        proc = _run_engine_cli(
            self.root,
            "init-engagement",
            "--client-name", "Apex Widgets Ltd",
            "--short-name", "ApexCLI",
            "--fy", "2026",
            "--year-end", "2026-12-31",
            "--framework", "IFRS for SMEs",
            "--currency", "USD",
            "--reference-scheme", "international",
        )
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        payload = json.loads(proc.stdout)
        folder = payload.get("folderName") or payload.get("folder")
        self.assertTrue((self.root / "_engine" / "live.ndjson").exists())
        records = _read_live_records(self.root)
        self.assertTrue(any(folder in json.dumps(r) for r in records), msg=f"folder {folder} not in live.ndjson: {str(records)[:400]}")

        # Mutating preferences via CLI must also auto-sync live.ndjson
        pref_proc = _run_engine_cli(
            self.root,
            "set-preferences",
            stdin_text=json.dumps({"patch": {"firmName": "Summit Audit Partners", "currency": "EUR", "currencySymbol": "€"}}),
        )
        self.assertEqual(pref_proc.returncode, 0, msg=pref_proc.stderr)
        records_after = _read_live_records(self.root)
        self.assertIn("Summit Audit Partners", json.dumps(records_after))

    def test_hash_chain_integrity_and_optimistic_concurrency(self) -> None:
        folder, child = _init_apex(self.root)
        eng = ae.read_engagement(child)
        rev0 = eng["revision"]

        res1 = ae.apply_app_command({
            "id": "CMD-CORE-TEST-0001",
            "folder": folder,
            "engagementId": eng["id"],
            "revision": rev0,
            "action": "sync",
            "changes": {"planning": {"strategy": "Combined substantive approach"}},
        }, role="preparer")
        self.assertTrue(res1)
        rev1 = ae.read_engagement(child)["revision"]
        self.assertNotEqual(rev1, rev0)

        # Verify history chain exists and links consecutively via prevHash
        hist = ae.read_engagement(child).get("history") or []
        self.assertGreaterEqual(len(hist), 1)
        for i in range(1, len(hist)):
            prev_hash = hist[i - 1].get("hash")
            if prev_hash:
                self.assertEqual(hist[i].get("prevHash"), prev_hash)

        # Stale revision must raise RevisionConflictError (CLI exit 3)
        with self.assertRaises(ae.RevisionConflictError):
            ae.apply_app_command({
                "id": "CMD-CORE-TEST-0002",
                "folder": folder,
                "engagementId": eng["id"],
                "revision": rev0,
                "action": "sync",
                "changes": {"planning": {"strategy": "Stale overwrite attempt"}},
            }, role="preparer")

        stale_proc = _run_engine_cli(
            self.root,
            "apply-app-command",
            "--approved-role", "preparer",
            stdin_text=json.dumps({
                "id": "CMD-CORE-TEST-0003",
                "folder": folder,
                "engagementId": eng["id"],
                "revision": rev0,
                "action": "sync",
                "changes": {"planning": {"strategy": "Stale overwrite via CLI"}},
            }),
        )
        self.assertEqual(stale_proc.returncode, 3, msg=f"expected exit 3, got {stale_proc.returncode}: {stale_proc.stderr}")

    def test_cross_platform_lock_raises_exit_4(self) -> None:
        _init_apex(self.root)
        # Hold the lock in-process and verify another CLI/in-proc acquisition fails with WorkspaceLockedError (exit 4)
        with ae.workspace_lock(timeout_seconds=0.5):
            with self.assertRaises(ae.WorkspaceLockedError):
                child_script = (
                    "import sys; from pathlib import Path; sys.path.insert(0, sys.argv[1]); "
                    "import audit_engine as ae; ae.use_root(Path(sys.argv[2])); "
                    "ae.workspace_lock(timeout_seconds=0.25).__enter__()"
                )
                r = subprocess.run([sys.executable, "-c", child_script, str(ENGINE_DIR), str(self.root)], capture_output=True, text=True, timeout=10)
                if r.returncode != 0:
                    raise ae.WorkspaceLockedError(r.stderr)
            proc = _run_engine_cli(self.root, "sync-all")
            self.assertEqual(proc.returncode, 4, msg=f"expected exit 4, got {proc.returncode}: {proc.stderr}")

    def test_staged_imports_valid_and_rejections(self) -> None:
        folder, _child = _init_apex(self.root)

        # Valid TB, GL, PY imports from Apex Widgets fixture
        tb_res = ae.stage_import(folder, str(FIXTURE_DIR / "trial-balance.csv"), kind="tb", period="FY2026", currency="USD", commit=True)
        self.assertTrue(tb_res.get("committed"))
        self.assertGreater(tb_res.get("rowCount", 0), 0)

        gl_res = ae.stage_import(folder, str(FIXTURE_DIR / "general-ledger.csv"), kind="gl", period="FY2026", currency="USD", commit=True)
        self.assertTrue(gl_res.get("committed"))

        py_res = ae.stage_import(folder, str(FIXTURE_DIR / "prior-trial-balance.csv"), kind="py", period="FY2025", currency="USD", commit=True)
        self.assertTrue(py_res.get("committed"))

        # Formula cell rejection (stage_import reports formula error and excludes row)
        formula_csv = self.root / "bad-formula.csv"
        formula_csv.write_text(
            "accountCode,accountName,debit,credit\n1000,Cash,=SUM(1+2),0\n",
            encoding="utf-8",
        )
        formula_res = ae.stage_import(folder, str(formula_csv), kind="tb", period="FY2026", commit=False)
        self.assertTrue(
            formula_res.get("valid") is False
            or any("formula" in json.dumps(e).lower() for e in (formula_res.get("errors") or [])),
            msg=f"formula cell not rejected/flagged: {formula_res}",
        )

        # Bad date rejection
        bad_date_csv = self.root / "bad-date.csv"
        bad_date_csv.write_text(
            "date,reference,accountCode,accountName,description,debit,credit\n"
            "2026-13-45,GL-999,1000,Cash,Invalid date,100.00,0.00\n",
            encoding="utf-8",
        )
        bad_date_res = ae.stage_import(folder, str(bad_date_csv), kind="gl", period="FY2026", commit=False)
        # Either rejected by exception or flagged in issues/quarantine/rejectedCount
        has_date_error = (
            bad_date_res.get("valid") is False
            or bad_date_res.get("quarantinedCount", 0) > 0
            or bad_date_res.get("rejectedCount", 0) > 0
            or bool(bad_date_res.get("errors") or bad_date_res.get("issues"))
        )
        self.assertTrue(has_date_error, msg=f"bad date was silently accepted: {bad_date_res}")

        # Duplicate reference/account rejection or warning
        dup_csv = self.root / "dup-gl.csv"
        dup_csv.write_text(
            "date,reference,accountCode,accountName,description,debit,credit\n"
            "2026-12-01,GL-DUP,6200,Opex,Line A,100.00,0.00\n"
            "2026-12-01,GL-DUP,6200,Opex,Line A dup,100.00,0.00\n",
            encoding="utf-8",
        )
        try:
            dup_res = ae.stage_import(folder, str(dup_csv), kind="gl", period="FY2026", commit=False)
            dup_flagged = (
                dup_res.get("valid") is False
                or dup_res.get("quarantinedCount", 0) > 0
                or dup_res.get("duplicateCount", 0) > 0
                or bool(dup_res.get("duplicates") or dup_res.get("errors") or dup_res.get("issues") or dup_res.get("warnings"))
            )
            self.assertTrue(dup_flagged, msg=f"duplicate GL row not flagged: {dup_res}")
        except ae.EngineError:
            pass

    def test_bidirectional_tb_gl_reconciliation_and_offsetting_variances(self) -> None:
        folder, _child = _init_apex(self.root)
        # First verify clean tie-out on Apex Widgets fixture
        tb_rows = list(csv.DictReader((FIXTURE_DIR / "trial-balance.csv").open(encoding="utf-8")))
        gl_rows = list(csv.DictReader((FIXTURE_DIR / "general-ledger.csv").open(encoding="utf-8")))

        clean_recon = ae.reconcile_accounts({
            "folder": folder,
            "tbRows": tb_rows,
            "glRows": gl_rows,
            "save": True,
        })
        self.assertTrue(clean_recon.get("balanced"), msg=clean_recon)
        self.assertTrue(all(abs(float(r.get("variance", 0))) < 0.01 for r in clean_recon.get("reconciledRows", [])))

        # Now inject offsetting variances: +500 on 1000 and -500 on 1100 (net = 0!)
        offset_tb = [dict(r) for r in tb_rows]
        for r in offset_tb:
            if r["accountCode"] == "1000":
                r["debit"] = str(float(r["debit"]) + 500.0)
                if "balance" in r:
                    r["balance"] = str(float(r["balance"]) + 500.0)
            if r["accountCode"] == "1100":
                r["debit"] = str(float(r["debit"]) - 500.0)
                if "balance" in r:
                    r["balance"] = str(float(r["balance"]) - 500.0)

        offset_recon = ae.reconcile_accounts({
            "folder": folder,
            "tbRows": offset_tb,
            "glRows": gl_rows,
            "save": False,
        })
        self.assertTrue(offset_recon.get("netZeroWithOpenVariances"), msg=offset_recon)
        unmatched = [r for r in offset_recon.get("reconciledRows", []) if abs(float(r.get("variance", 0))) > 0.01]
        codes = {r.get("accountCode") for r in unmatched}
        self.assertIn("1000", codes, msg=f"offsetting variance on 1000 hidden: {offset_recon}")
        self.assertIn("1100", codes, msg=f"offsetting variance on 1100 hidden: {offset_recon}")
        self.assertEqual(len(unmatched), 2)

    def test_materiality_versioning_reopening_and_misstatements(self) -> None:
        folder, child = _init_apex(self.root)
        eng = ae.read_engagement(child)

        # Preparer sets preliminary materiality
        ae.apply_app_command({
            "id": "CMD-MAT-TEST-0001",
            "folder": folder,
            "engagementId": eng["id"],
            "revision": eng["revision"],
            "action": "sync",
            "changes": {
                "materiality": {"om": 15000, "pm": 11250, "ct": 750, "benchmark": "Profit before tax", "benchmarkAmount": 149800, "pct": 10, "preliminary": True},
            },
        }, role="preparer")
        eng_p1 = ae.read_engagement(child)
        self.assertFalse(ae.confirmed_materiality(eng_p1))

        # Partner confirms materiality
        ae.apply_app_command({
            "id": "CMD-MAT-TEST-0002",
            "folder": folder,
            "engagementId": eng["id"],
            "revision": eng_p1["revision"],
            "action": "sync",
            "changes": {
                "materiality": {"om": 15000, "pm": 11250, "ct": 750, "benchmark": "Profit before tax", "benchmarkAmount": 149800, "pct": 10, "preliminary": False},
                "materialityConfirmedBy": ae.ROLE_ACTOR["partner"],
                "materialityConfirmedAt": ae.now_local(),
            },
        }, role="partner", approval_source="Partner email approval 2026-12-23")
        eng_conf = ae.read_engagement(child)
        self.assertTrue(ae.confirmed_materiality(eng_conf))
        self.assertEqual(eng_conf["materialityConfirmedBy"], ae.ROLE_ACTOR["partner"])

        # Revising materiality after confirmation must reopen materiality / track version
        ae.apply_app_command({
            "id": "CMD-MAT-TEST-0003",
            "folder": folder,
            "engagementId": eng["id"],
            "revision": eng_conf["revision"],
            "action": "sync",
            "changes": {
                "materiality": {"om": 12000, "pm": 9000, "ct": 600, "benchmark": "Profit before tax", "benchmarkAmount": 149800, "pct": 8, "preliminary": True},
            },
        }, role="preparer")
        eng_rev = ae.read_engagement(child)
        self.assertEqual(eng_rev["materiality"]["om"], 12000)
        self.assertTrue(
            eng_rev.get("planning", {}).get("materialityReopened") is True
            or not ae.confirmed_materiality(eng_rev)
        )

        # Misstatement summary threshold checks
        eng_rev["materiality"] = {"om": 10000, "pm": 7500, "ct": 500}
        eng_rev["exceptions"] = [
            {"id": "EX-1", "section": "OPEX", "status": "Open", "variance": 300},
            {"id": "EX-2", "section": "OPEX", "status": "Open", "variance": 4000},
        ]
        summary = ae.misstatement_summary(eng_rev)
        self.assertEqual(summary.get("totalUncorrected"), 4300.0)
        self.assertTrue(summary.get("aboveClearlyTrivial"))
        self.assertFalse(summary.get("abovePerformanceMateriality"))
        self.assertFalse(summary.get("aboveOverallMateriality"))

    def _misstatement_eng(self, exceptions: list[dict], journals: list[dict]) -> dict:
        return {
            "materiality": {"om": 50000, "pm": 30000, "ct": 1000},
            "exceptions": exceptions,
            "journals": journals,
        }

    def test_misstatement_dedup_leaves_ambiguous_aud_journal_separate(self) -> None:
        eng = self._misstatement_eng(
            exceptions=[
                {"id": "EX-1", "section": "OPEX", "status": "Open", "variance": 1000},
                {"id": "EX-2", "section": "OPEX", "status": "Open", "variance": 1000},
            ],
            journals=[
                {"id": "J-1", "type": "AUD", "section": "OPEX", "amount": 1000, "status": "Proposed", "description": "Exposure check"},
            ],
        )
        summary = ae.misstatement_summary(eng)
        self.assertEqual(summary.get("totalUncorrected"), 3000.0)
        journal_item = next(item for item in summary["items"] if item["id"] == "J-1")
        self.assertNotIn("linkedExceptionId", journal_item)
        self.assertFalse(journal_item.get("deduplicated", False))

    def test_misstatement_dedup_links_a_unique_open_candidate(self) -> None:
        eng = self._misstatement_eng(
            exceptions=[
                {"id": "EX-1", "section": "OPEX", "status": "Open", "variance": 1000},
            ],
            journals=[
                {"id": "J-1", "type": "AUD", "section": "OPEX", "amount": 1000, "status": "Proposed", "description": "Exposure check"},
            ],
        )
        summary = ae.misstatement_summary(eng)
        self.assertEqual(summary.get("totalUncorrected"), 1000.0)
        journal_item = next(item for item in summary["items"] if item["id"] == "J-1")
        self.assertEqual(journal_item.get("linkedExceptionId"), "EX-1")
        self.assertTrue(journal_item.get("deduplicated"))

    def test_a_cleared_exception_does_not_hide_a_journal_nobody_posted(self) -> None:
        exceptions = [{"id": "EXC-0001", "section": "OPEX", "status": "Cleared", "variance": 28000}]
        waived = {"id": "AUD01", "type": "AUD", "amount": 28000, "status": "Waived", "description": "Last year's audit fee, EXC-0001"}
        summary = ae.misstatement_summary(self._misstatement_eng(exceptions, [waived]))
        self.assertEqual(summary["totalUncorrected"], 28000.0)
        posted = {**waived, "id": "AUD02", "status": "Posted"}
        summary = ae.misstatement_summary(self._misstatement_eng(exceptions, [waived, posted]))
        self.assertEqual((summary["totalUncorrected"], summary["corrected"]), (0.0, 28000.0))

    def test_misstatement_dedup_honors_explicit_exception_ref(self) -> None:
        eng = self._misstatement_eng(
            exceptions=[
                {"id": "EX-A", "section": "OPEX", "status": "Open", "variance": 1000},
                {"id": "EX-B", "section": "OPEX", "status": "Open", "variance": 1000},
            ],
            journals=[
                {"id": "J-1", "type": "AUD", "section": "OPEX", "amount": 1000, "status": "Proposed", "exceptionRef": "EX-B", "description": "Exposure check"},
            ],
        )
        summary = ae.misstatement_summary(eng)
        self.assertEqual(summary.get("totalUncorrected"), 2000.0)
        journal_item = next(item for item in summary["items"] if item["id"] == "J-1")
        self.assertEqual(journal_item.get("linkedExceptionId"), "EX-B")
        self.assertTrue(journal_item.get("deduplicated"))

    def test_misstatement_dedup_keeps_later_adjusted_journal_corrected(self) -> None:
        eng = self._misstatement_eng(
            exceptions=[
                {"id": "EX-1", "section": "OPEX", "status": "Open", "variance": 1000},
            ],
            journals=[
                {"id": "J-1", "type": "AUD", "section": "OPEX", "amount": 1000, "status": "Proposed", "exceptionRef": "EX-1", "description": "Initial proposal"},
                {"id": "J-2", "type": "AUD", "section": "OPEX", "amount": 1000, "status": "Adjusted", "exceptionRef": "EX-1", "description": "Posted adjustment"},
            ],
        )
        summary = ae.misstatement_summary(eng)
        self.assertEqual(summary.get("corrected"), 1000.0)
        self.assertEqual(summary.get("uncorrected"), 0.0)
        journal_item = next(item for item in summary["items"] if item["id"] == "J-2")
        self.assertEqual(journal_item.get("classification"), "corrected")

    def test_misstatement_dedup_matches_exception_id_in_description_when_basis_exists(self) -> None:
        eng = self._misstatement_eng(
            exceptions=[
                {"id": "EX-1", "section": "OPEX", "status": "Open", "variance": 1000},
                {"id": "EX-2", "section": "OPEX", "status": "Open", "variance": 1000},
            ],
            journals=[
                {"id": "J-1", "type": "AUD", "section": "OPEX", "amount": 1000, "status": "Proposed", "basis": "Audit finding", "description": "Adjusting EX-2 exposure"},
            ],
        )
        summary = ae.misstatement_summary(eng)
        self.assertEqual(summary.get("totalUncorrected"), 2000.0)
        journal_item = next(item for item in summary["items"] if item["id"] == "J-1")
        self.assertEqual(journal_item.get("linkedExceptionId"), "EX-2")
        self.assertTrue(journal_item.get("deduplicated"))

    def test_journal_rules_use_configured_initials_not_legacy(self) -> None:
        folder, child = _init_apex(self.root, initials="JD")
        eng = ae.read_engagement(child)
        # Confirm materiality so OVR (< ct=750) rule can be verified
        ae.apply_app_command({
            "id": "CMD-JNL-MAT-0001",
            "folder": folder,
            "engagementId": eng["id"],
            "revision": eng["revision"],
            "action": "sync",
            "changes": {
                "materiality": {"om": 15000, "pm": 11250, "ct": 750, "preliminary": False},
                "materialityConfirmedBy": ae.ROLE_ACTOR["partner"],
                "materialityConfirmedAt": ae.now_local(),
            },
        }, role="partner", approval_source="Partner approval for journal test")
        eng = ae.read_engagement(child)

        # Valid OVR (< ct) / RCL (same-stmt) / AUD journals with configured JD initials
        ae.validate_journals(eng, [
            {"id": "J-1", "type": "OVR", "amount": 500, "description": "JD - Being entry to record accrual", "drAccount": "6200", "crAccount": "2000", "drStmt": "P&L", "crStmt": "BS", "assertion": "Accuracy", "owner": "Jane Doe", "status": "Proposed"},
            {"id": "J-2", "type": "RCL", "amount": 500, "description": "JD - Being entry to reclassify deposit", "drAccount": "1100", "crAccount": "1200", "drStmt": "BS", "crStmt": "BS", "assertion": "Classification", "owner": "Jane Doe", "status": "Proposed"},
            {"id": "J-3", "type": "AUD", "amount": 2000, "description": "JD - Being entry to adjust error", "drAccount": "6200", "crAccount": "2000", "drStmt": "P&L", "crStmt": "BS", "assertion": "Completeness", "owner": "Jane Doe", "status": "Proposed"},
        ])

        # OVR >= ct must fail!
        with self.assertRaises((ae.EngineError, ValueError)):
            ae.validate_journals(eng, [
                {"id": "J-BIGOVR", "type": "OVR", "amount": 1000, "description": "JD - Being entry too big for OVR", "drAccount": "6200", "crAccount": "2000", "drStmt": "P&L", "crStmt": "BS", "assertion": "Accuracy", "owner": "Jane Doe", "status": "Proposed"},
            ])

        # Cross-statement RCL must fail!
        with self.assertRaises((ae.EngineError, ValueError)):
            ae.validate_journals(eng, [
                {"id": "J-XRCL", "type": "RCL", "amount": 500, "description": "JD - Being entry cross stmt", "drAccount": "6200", "crAccount": "2000", "drStmt": "P&L", "crStmt": "BS", "assertion": "Classification", "owner": "Jane Doe", "status": "Proposed"},
            ])

        # Non-positive journal amount must fail
        with self.assertRaises((ae.EngineError, ValueError)):
            ae.validate_journals(eng, [
                {"id": "J-BAD", "type": "AUD", "amount": -50, "description": "JD - Being entry negative", "drAccount": "6200", "crAccount": "2000", "drStmt": "P&L", "crStmt": "BS", "assertion": "Accuracy", "owner": "Jane Doe", "status": "Proposed"},
            ])

        # Invalid journal type must fail
        with self.assertRaises((ae.EngineError, ValueError)):
            ae.validate_journals(eng, [
                {"id": "J-TYPE", "type": "ZZZ", "amount": 100, "description": "JD - Being entry bad type", "drAccount": "6200", "crAccount": "2000", "drStmt": "P&L", "crStmt": "BS", "assertion": "Accuracy", "owner": "Jane Doe", "status": "Proposed"},
            ])

        # Confirm hardcoded legacy initials prefix is NOT required anywhere in audit_engine.py
        src = (ENGINE_DIR / "audit_engine.py").read_text(encoding="utf-8")
        self.assertNotIn("B" + "K - Being entry", src)


    def test_normalize_fy_and_init_engagement(self):
        self.assertEqual(ae.normalize_fy("2026"), "2026")
        self.assertEqual(ae.normalize_fy("FY2026"), "2026")
        self.assertEqual(ae.normalize_fy("fy2026"), "2026")
        self.assertEqual(ae.normalize_fy("FY 2026"), "2026")
        self.assertEqual(ae.normalize_fy("FY-2026"), "2026")
        for bad in ("", "26", "FY26", "20267", "FYABCD", "not-a-year"):
            with self.assertRaises(ValueError, msg=f"expected invalid fy to fail: {bad!r}"):
                ae.normalize_fy(bad)

        args = types.SimpleNamespace(
            client_name="FY Normalize Co",
            short_name="FYNormCo",
            fy="FY2026",
            year_end="2026-12-31",
            framework="IFRS for SMEs",
            currency="ZAR",
            reference_scheme="caseware",
            jurisdiction_profile="",
            reviewer="",
            caseware_path="",
            om="",
            pm="",
            ct="",
            py_notes="",
        )
        ae.use_root(self.root)
        eng = ae.init_engagement(args)
        self.assertEqual(eng["fy"], "2026")
        self.assertEqual(eng["folderName"], "FYNormCo FY2026")

    def test_subledger_age_analysis_csv_and_xlsx(self):
        _, child = _init_apex(self.root, short="AgeTestCo", fy="2026")
        examples_dir = REPO_ROOT / "examples" / "apex-widgets-full-fy2026"
        cust_csv = examples_dir / "customer-age-analysis.csv"
        supp_csv = examples_dir / "supplier-age-analysis.csv"

        # Customer age analysis CSV commits cleanly, skips Total row, captures aging buckets
        res_cust = ae.stage_import(child.name, str(cust_csv), kind="subledger", period="FY2026", currency="USD", commit=True)
        self.assertTrue(res_cust["ok"])
        self.assertTrue(res_cust["committed"])
        self.assertEqual(res_cust["rowCount"], 18)
        self.assertTrue(all(r["rowType"] == "age_analysis" for r in res_cust["rows"]))
        self.assertTrue(all(r["subledgerType"] == "age_analysis_debtors" for r in res_cust["rows"]))
        self.assertFalse(any(r["accountName"].casefold() == "total" for r in res_cust["rows"]))
        first_cust = res_cust["rows"][0]
        self.assertEqual(first_cust["accountName"], "Alder Industrial Systems Ltd")
        self.assertEqual(first_cust["current"], 32400.0)
        self.assertEqual(first_cust["days30"], 14200.0)
        self.assertEqual(first_cust["balance"], 46600.0)

        # Supplier age analysis CSV also commits cleanly in the same period without false overlap conflict
        res_supp = ae.stage_import(child.name, str(supp_csv), kind="subledger", period="FY2026", currency="USD", commit=True)
        self.assertTrue(res_supp["ok"])
        self.assertTrue(res_supp["committed"])
        self.assertEqual(res_supp["rowCount"], 14)
        self.assertTrue(all(r["subledgerType"] == "age_analysis_creditors" for r in res_supp["rows"]))

        # XLSX age analysis workbook imports cleanly
        from openpyxl import Workbook
        xlsx_path = self.root / "custom-age-analysis.xlsx"
        wb = Workbook()
        ws = wb.active
        ws.append(["Synthetic Co — Age Analysis (as at 31 Dec 2026)"])
        ws.append(["Counterparty", "Current", "30 days", "60 days", "90 days", "120+ days", "Total", "Recast"])
        ws.append(["Alpha Buyer", 1000.00, 500.00, 250.00, 0.00, 100.00, 1850.00, 0.00])
        ws.append(["Beta Buyer", 2000.00, 0.00, 0.00, 0.00, 0.00, 2000.00, 0.00])
        ws.append(["Total", 3000.00, 500.00, 250.00, 0.00, 100.00, 3850.00, 0.00])
        wb.save(xlsx_path)
        res_xlsx = ae.stage_import(child.name, str(xlsx_path), kind="subledger", period="FY2026", currency="USD", commit=True)
        self.assertTrue(res_xlsx["ok"])
        self.assertEqual(res_xlsx["rowCount"], 2)
        self.assertEqual(res_xlsx["rows"][0]["days120"], 100.0)
        self.assertEqual(res_xlsx["rows"][0]["balance"], 1850.0)

        # GL-style subledger still imports cleanly alongside age analyses
        gl_sub_csv = self.root / "gl-subledger.csv"
        gl_sub_csv.write_text(
            "accountCode,accountName,date,reference,debit,credit\n"
            "1200,Trade Receivables,2026-06-15,INV-100,1500.00,0.00\n",
            encoding="utf-8",
        )
        res_gl_sub = ae.stage_import(child.name, str(gl_sub_csv), kind="subledger", period="FY2026", currency="USD", commit=True)
        self.assertTrue(res_gl_sub["ok"])
        self.assertEqual(res_gl_sub["rowCount"], 1)
        self.assertEqual(res_gl_sub["rows"][0]["rowType"], "transaction")


if __name__ == "__main__":
    unittest.main()
