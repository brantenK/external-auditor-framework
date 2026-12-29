"""Writes a plain, editable Word document with the standard library only.

It covers what a letter needs: headings, paragraphs, lists, tables, a shaded note, and a header and footer on every
page. ``gap()`` marks text the auditor still has to fill in, and it prints highlighted and in square brackets.
"""
from __future__ import annotations

from pathlib import Path
import re
from typing import Any
import zipfile
from xml.sax.saxutils import escape

_OPEN, _CLOSE, _BOLD = "\ue000", "\ue001", "\ue002"
_NOT_XML = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]")
_W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
_PAGE_WIDTH = 9356  # A4 less the margins, in twentieths of a point.


def value(text: Any) -> str:
    """Text from the file, with anything that could be read as this module's own markers removed."""
    return re.sub("[\ue000-\ue002]", "", _NOT_XML.sub("", str(text if text is not None else ""))).strip()


def gap(text: str) -> str:
    """Something a person still has to fill in or decide."""
    return f"{_OPEN}{value(text)}{_CLOSE}"


def bold(text: str) -> str:
    return f"{_BOLD}{text}{_BOLD}"


def _run(text: str, props: str) -> str:
    parts = []
    for index, line in enumerate(text.split("\n")):
        if index:
            parts.append("<w:br/>")
        if line:
            parts.append(f'<w:t xml:space="preserve">{escape(line)}</w:t>')
    return f"<w:r>{f'<w:rPr>{props}</w:rPr>' if props else ''}{''.join(parts)}</w:r>" if parts else ""


def _runs(text: str, props: str = "") -> str:
    out, strong = [], False
    for piece in re.split(f"({_OPEN}[^{_CLOSE}]*{_CLOSE}|{_BOLD})", _NOT_XML.sub("", text)):
        if piece == _BOLD:
            strong = not strong
        elif piece.startswith(_OPEN):
            out.append(_run(f"[{piece[1:-1]}]", ("<w:b/>" if strong else "") + props + '<w:highlight w:val="yellow"/>'))
        elif piece:
            out.append(_run(piece, ("<w:b/>" if strong else "") + props))
    return "".join(out)


class Document:
    def __init__(self, title: str, header: str, footer: str):
        self.title, self.header, self.footer = title, header, footer
        self.body: list[str] = []
        self.gaps: list[str] = []  # What a person still has to fill in, in reading order.
        self.lines: list[str] = []  # The same text, plain, for checks before the file is released.

    def _add(self, xml: str, *text: str) -> None:
        self.body.append(xml)
        for line in text:
            self.gaps += [found for found in re.findall(f"{_OPEN}([^{_CLOSE}]*){_CLOSE}", line) if found not in self.gaps]
        self.lines += [re.sub("[\ue000-\ue002]", "", line) for line in text]

    def _paragraph(self, text: str, style: str = "", extra: str = "", props: str = "") -> str:
        head = (f'<w:pStyle w:val="{style}"/>' if style else "") + extra
        return f"<w:p>{f'<w:pPr>{head}</w:pPr>' if head else ''}{_runs(text, props)}</w:p>"

    def heading(self, text: str, level: int = 1) -> None:
        self._add(self._paragraph(text, "Title" if level == 0 else f"Heading{level}"), text)

    def text(self, *paragraphs: str) -> None:
        for text in paragraphs:
            if text:
                self._add(self._paragraph(text), text)

    def bullets(self, items: list[str]) -> None:
        for text in items:
            if text:
                self._add(self._paragraph(text, "ListBullet", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'), text)

    def table(self, header: list[str], rows: list[list[Any]], widths: list[int], money: tuple[int, ...] = ()) -> None:
        total = sum(widths)
        sizes = [_PAGE_WIDTH * width // total for width in widths]

        def cell(text: str, index: int, head: bool) -> str:
            align = '<w:jc w:val="right"/>' if index in money else ""
            shade = '<w:shd w:val="clear" w:color="auto" w:fill="E2E8F0"/>' if head else ""
            return (f'<w:tc><w:tcPr><w:tcW w:w="{sizes[index]}" w:type="dxa"/>{shade}</w:tcPr>'
                    f'{self._paragraph(bold(text) if head else text, "TableText", align)}</w:tc>')

        grid = "".join(f'<w:gridCol w:w="{size}"/>' for size in sizes)
        lines = [f'<w:tr><w:trPr><w:cantSplit/>{"<w:tblHeader/>" if head else ""}</w:trPr>{"".join(cell(str(text), i, head) for i, text in enumerate(row))}</w:tr>'
                 for head, row in [(True, header), *((False, row) for row in rows)]]
        self._add(f'<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="{_PAGE_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr>'
                  f"<w:tblGrid>{grid}</w:tblGrid>{''.join(lines)}</w:tbl>{self._paragraph('')}",
                  *(" | ".join(map(str, row)) for row in [header, *rows]))

    def note(self, title: str, items: list[str]) -> None:
        """A shaded box for the person preparing the letter, to delete before it goes out."""
        inner = self._paragraph(bold(title), "TableText") + "".join(
            self._paragraph(text, "TableText", '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>') for text in items)
        self._add(f'<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="{_PAGE_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="{_PAGE_WIDTH}"/></w:tblGrid>'
                  f'<w:tr><w:tc><w:tcPr><w:tcW w:w="{_PAGE_WIDTH}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="FEF3C7"/></w:tcPr>{inner}</w:tc></w:tr></w:tbl>{self._paragraph("")}',
                  title, *items)

    def signature(self, lines: list[str]) -> None:
        """A block to sign by hand. Nothing here is ever filled in as a signature."""
        for text in lines:
            self._add(self._paragraph(text, "", '<w:keepNext/><w:spacing w:before="200" w:after="0"/>'), text)
        self._add(self._paragraph(""))

    def page_break(self) -> None:
        self._add('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')

    def save(self, path: Path) -> Path:
        path.parent.mkdir(parents=True, exist_ok=True)
        section = ('<w:sectPr><w:headerReference w:type="default" r:id="rId3"/><w:footerReference w:type="default" r:id="rId4"/><w:pgSz w:w="11906" w:h="16838"/>'
                   '<w:pgMar w:top="1418" w:right="1275" w:bottom="1134" w:left="1275" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>')
        number = ('<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r>'
                  '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>')
        small = '<w:sz w:val="16"/>'
        head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        parts = {
            "[Content_Types].xml": head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Default Extension="xml" ContentType="application/xml"/>' + "".join(
                    f'<Override PartName="/{name}" ContentType="application/vnd.openxmlformats-{kind}+xml"/>' for name, kind in (
                        ("word/document.xml", "officedocument.wordprocessingml.document.main"), ("word/styles.xml", "officedocument.wordprocessingml.styles"),
                        ("word/numbering.xml", "officedocument.wordprocessingml.numbering"), ("word/header1.xml", "officedocument.wordprocessingml.header"),
                        ("word/footer1.xml", "officedocument.wordprocessingml.footer"), ("docProps/core.xml", "package.core-properties"))) + "</Types>",
            "_rels/.rels": head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
            "docProps/core.xml": head + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
                f"<dc:title>{escape(value(self.title))}</dc:title><dc:creator>External Auditor Framework</dc:creator></cp:coreProperties>",
            "word/_rels/document.xml.rels": head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + "".join(
                f'<Relationship Id="rId{i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}" Target="{target}"/>' for i, (kind, target) in enumerate(
                    (("styles", "styles.xml"), ("numbering", "numbering.xml"), ("header", "header1.xml"), ("footer", "footer1.xml")), start=1)) + "</Relationships>",
            "word/document.xml": head + f"<w:document {_W}><w:body>{''.join(self.body)}{section}</w:body></w:document>",
            "word/header1.xml": head + f'<w:hdr {_W}>{self._paragraph(self.header, "", "<w:jc w:val=%sright%s/>" % (chr(34), chr(34)), "<w:b/><w:color w:val=%sB91C1C%s/>" % (chr(34), chr(34)) + small)}</w:hdr>',
            "word/footer1.xml": head + f'<w:ftr {_W}><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="{_PAGE_WIDTH}"/></w:tabs></w:pPr>{_runs(self.footer, small)}<w:r><w:tab/></w:r>{number}</w:p></w:ftr>',
            "word/styles.xml": head + _STYLES,
            "word/numbering.xml": head + f'<w:numbering {_W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8226;"/><w:lvlJc w:val="left"/>'
                '<w:pPr><w:ind w:left="425" w:hanging="283"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>',
        }
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as package:
            for name, content in parts.items():
                package.writestr(name, content.encode("utf-8"))
        return path


def _style(name: str, label: str, paragraph: str, run: str, *, based: str = "Normal") -> str:
    return (f'<w:style w:type="paragraph" w:styleId="{name}"><w:name w:val="{label}"/><w:basedOn w:val="{based}"/><w:qFormat/>'
            f"<w:pPr>{paragraph}</w:pPr><w:rPr>{run}</w:rPr></w:style>")


_STYLES = (
    f'<w:styles {_W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault>'
    '<w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
    + _style("Title", "Title", '<w:spacing w:after="200"/>', '<w:b/><w:sz w:val="28"/>')
    + _style("Heading1", "heading 1", '<w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="24"/>')
    + _style("Heading2", "heading 2", '<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/>', '<w:b/><w:sz w:val="21"/>')
    + _style("ListBullet", "List Bullet", '<w:spacing w:after="60"/>', "")
    + _style("TableText", "Table Text", '<w:spacing w:before="40" w:after="40" w:line="240" w:lineRule="auto"/>', '<w:sz w:val="18"/>')
    + '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>'
    + "".join(f'<w:{side} w:val="single" w:sz="4" w:space="0" w:color="94A3B8"/>' for side in ("top", "left", "bottom", "right", "insideH", "insideV"))
    + '</w:tblBorders><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>'
)
