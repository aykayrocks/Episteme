"""Reading a paper that PubMed Central has as structured text (XML) and not as a PDF.

These are mostly authors' own versions of papers. PubMed Central offers them for text mining.
"""

import re
import xml.etree.ElementTree as ET
from collections.abc import Iterator

from episteme.sections import BACK, OTHER, heading_kind
from episteme.sentences import Sentence, split_text

# Parts that are not running text.
SKIP = {
    "caption", "disp-formula", "fig", "fig-group", "fn", "graphic", "inline-formula", "label",
    "math", "media", "supplementary-material", "table", "table-wrap", "table-wrap-group",
    "tex-math", "title",
}  # fmt: skip


def read_manuscript(content: bytes) -> list[Sentence]:
    """Return the sentences of the paper, or nothing if the file has no more than an abstract."""
    try:
        root = ET.fromstring(content)
    except ET.ParseError:
        return []
    body = root.find("body")
    sentences = list(_read_section(body, OTHER)) if body is not None else []
    if not sentences:
        return []
    abstracts = [
        sentence
        for abstract in root.iterfind("./front//abstract")
        # Other types are summaries in pictures, or for the general public.
        if abstract.get("abstract-type") in (None, "structured")
        for paragraph in abstract.iter("p")
        for sentence in _read_paragraph(paragraph, "abstract")
    ]
    return abstracts + sentences


def _read_section(parent: ET.Element, section: str) -> Iterator[Sentence]:
    for child in parent:
        if child.tag == "sec":
            title = child.find("title")
            name = _read_text(title) if title is not None else ""
            kind = (heading_kind(name, "") if name else None) or section
            if kind != BACK:
                yield from _read_section(child, kind)
        elif child.tag == "p":
            yield from _read_paragraph(child, section)
        elif child.tag in {"list", "list-item", "disp-quote", "boxed-text"}:
            yield from _read_section(child, section)


def _read_paragraph(paragraph: ET.Element, section: str) -> Iterator[Sentence]:
    for text in split_text(_read_text(paragraph)):
        yield Sentence(text, None, section)


def _read_text(element: ET.Element) -> str:
    text = " ".join("".join(_pieces(element)).split())
    # A reference number that we left out can leave a space behind.
    return re.sub(r" (?=[.,;:](?: |$))", "", text)


def _pieces(element: ET.Element) -> Iterator[str]:
    yield element.text or ""
    for child in element:
        if child.tag not in SKIP and not _is_reference_number(child):
            yield from _pieces(child)
        yield child.tail or ""


def _is_reference_number(element: ET.Element) -> bool:
    """A small raised number, as in "pupils⁴". Without its height it would read "pupils4"."""
    raised = element if element.tag == "sup" else element.find("sup")
    link = element if element.tag == "xref" else element.find("xref")
    return raised is not None and link is not None and link.get("ref-type") == "bibr"
