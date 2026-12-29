"""An approval can't be dated in the future, and other dates in the same text are left alone."""
from __future__ import annotations

import sys
import unittest
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "engine"))

import audit_engine as ae  # noqa: E402

NEXT = date.today().year + 1


class ApprovalDates(unittest.TestCase):
    def test_a_future_date_is_refused_in_every_usual_form(self) -> None:
        soon = date.today() + timedelta(days=10)
        for text in (f"Signed memo of 2 March {NEXT}", f"Email, March 2nd, {NEXT}", f"Memo {NEXT}-03-02", f"Memo {NEXT}/03/02",
                     f"Memo 02/03/{NEXT}", f"Minutes of 5 Sept {NEXT}", f"Memo {soon.isoformat()}"):
            with self.subTest(text), self.assertRaisesRegex(ValueError, "has not happened yet"):
                ae.refuse_future_approval(text)

    def test_dates_that_make_sense_are_accepted(self) -> None:
        today = date.today()
        for text in ("", None, "Partner email", f"Signed memo of {today.isoformat()}", "Memo of 2 March 2020", "Memo 31/02/2020",
                     f"Memo on the audit for the year ended 28 February {NEXT}", f"Plan for the period ending {NEXT}-06-30", f"Reference {NEXT}-99-99"):
            with self.subTest(text):
                ae.refuse_future_approval(text)


if __name__ == "__main__":
    unittest.main()
