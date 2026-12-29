"""Read written amounts without guessing which separator is the decimal one.

South African and European exports write 1 234,56 or 1.234,56; others write
1,234.56. Dropping every comma turns 1 000,50 into 100050, so each amount is
classified first and only converted once its format is known.
"""
from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

POINT = "decimal-point"
COMMA = "decimal-comma"
AMOUNT_FORMATS = (POINT, COMMA)

# Ordinary, no-break, thin, figure and narrow no-break spaces all group digits.
_SPACE = "[ \t\u00a0\u2007\u2009\u202f]"
_SPACED = re.compile(rf"\d{{1,3}}(?:{_SPACE}\d{{3}})+")
# Allows 1,234,567 and the lakh grouping 12,34,567.
_COMMA_GROUPED = re.compile(r"\d{1,3}(?:,\d{2,3})*,\d{3}")
_POINT_GROUPED = re.compile(r"\d{1,3}(?:\.\d{3})+")
# The usual way an amount is exported. It reads one way only, and a ledger holds tens of thousands of them.
_PLAIN = re.compile(r"[0-9]+\.[0-9]{1,2}")
_WHOLE = re.compile(r"[0-9]+")


class AmbiguousAmount(ValueError):
    """The text is a valid amount in both formats, with different values."""


def _split(value) -> tuple[str, bool]:
    """Return the digits-and-separators body and whether brackets make it negative."""
    text = str(value if value is not None else "").strip()
    negative = text.startswith("(") and text.endswith(")")
    text = text.replace("(", "").replace(")", "").strip()
    text = re.sub(r"^R\s*", "", text, flags=re.I)
    return re.sub(rf"^([+-]){_SPACE}+", r"\1", text), negative


def amount_style(value) -> str | None:
    """Classify written text: POINT, COMMA, "ambiguous", "invalid", or None when no separator decides it."""
    if value is None or isinstance(value, (int, float, Decimal)):
        return None
    if isinstance(value, str) and _PLAIN.fullmatch(value):
        return POINT
    body, _ = _split(value)
    body = body.lstrip("+-")
    if not body or re.fullmatch(r"\d+", body) or _SPACED.fullmatch(body):
        return None
    if re.fullmatch(r"\d*\.?\d+[eE][+-]?\d+", body):
        return POINT
    if not re.fullmatch(rf"(?:[\d.,]|{_SPACE})+", body):
        return "invalid"
    commas, points = body.count(","), body.count(".")
    if commas and points:
        decimal_sep, group = (".", _COMMA_GROUPED) if body.rfind(".") > body.rfind(",") else (",", _POINT_GROUPED)
        whole, _, fraction = body.rpartition(decimal_sep)
        if not group.fullmatch(whole) or not re.fullmatch(r"\d*", fraction):
            return "invalid"
        return POINT if decimal_sep == "." else COMMA
    if not commas and not points:
        return "invalid"  # irregular spacing such as "12 34"
    separator, style, other, grouped = (
        (",", COMMA, POINT, _COMMA_GROUPED) if commas else (".", POINT, COMMA, _POINT_GROUPED)
    )
    if body.count(separator) > 1:
        return other if grouped.fullmatch(body) else "invalid"
    whole, _, fraction = body.partition(separator)
    if _SPACED.fullmatch(whole):
        return style if re.fullmatch(r"\d+", fraction) else "invalid"
    if not re.fullmatch(r"\d*", whole) or not re.fullmatch(r"\d*", fraction) or not (whole or fraction):
        return "invalid"
    if separator == "," and not fraction:
        return "invalid"
    if len(fraction) == 3 and re.fullmatch(r"[1-9]\d{0,2}", whole):
        return "ambiguous"
    return style


def parse_amount(value, amount_format: str | None = None) -> Decimal:
    """Convert a number or written amount. Raises ValueError rather than guessing.

    amount_format settles amounts such as 1,234 that are valid both ways, and
    rejects amounts written in the other format.
    """
    if isinstance(value, bool):
        raise ValueError("not an amount")
    if isinstance(value, str) and (_WHOLE.fullmatch(value) or (amount_format != COMMA and _PLAIN.fullmatch(value))):
        return Decimal(value)
    body, negative = _split(value)
    if body in {"", "-"}:
        return Decimal(0)
    style = amount_style(value)
    if style == "invalid":
        raise ValueError("not an amount")
    if style == "ambiguous":
        if amount_format not in AMOUNT_FORMATS:
            raise AmbiguousAmount(f"{str(value).strip()!r} can be read two ways")
        style = amount_format
    elif style and amount_format in AMOUNT_FORMATS and style != amount_format:
        raise ValueError(f"not written with a {amount_format.replace('-', ' ')}")
    body = re.sub(_SPACE, "", body)
    body = body.replace(".", "").replace(",", ".") if style == COMMA else body.replace(",", "")
    try:
        number = Decimal(body)
    except InvalidOperation:
        raise ValueError("not an amount") from None
    if not number.is_finite():
        raise ValueError("not an amount")
    return -number if negative else number


def parse_typed_amount(value) -> Decimal:
    """Read an amount typed into the app, which shows 1,234.56: a lone 1,234 means 1234."""
    try:
        return parse_amount(value)
    except AmbiguousAmount:
        return parse_amount(value, POINT)
