"""Turning the raw text of a PDF into clean paragraphs, each with its page number."""

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass

from episteme.sections import FRONT, heading_kind
from episteme.symbols import STROKE, UNREADABLE

# Journals print their name, the authors or the page number in the first and last lines of a page.
EDGE_LINES = 3
SHORT_LINE = 0.8
# Characters that look right on paper but are not the ones people type and search for.
REPLACEMENTS = str.maketrans(
    {
        # The Royal Society of Chemistry has codes of its own for these pairs of letters.
        "\ue103": "fi", "\ue104": "fl", "\ue09d": "ft",
        "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st",
        "‐": "-", "‑": "-", "\u00ad": "-", "\u00a0": " ", "\u2009": " ", "\u202f": " ",
        "\u200b": None, "\x00": None,
    }
    # The pieces that fonts build tall brackets from.
    | {code: None for code in range(0xF8E5, 0xF8FF) if code not in range(0xF8E8, 0xF8EB)}
)  # fmt: skip
CONTROL = r"[\x01-\x08\x0e-\x1b\x7f-\x84\x86-\x9f]"
# Some fonts draw a symbol in two steps, and many have a small circle instead of a degree sign.
SYMBOL_REPAIRS = (
    (re.compile(f"{STROKE} ?="), "≠"),
    (re.compile("R©"), "®"),
    (re.compile("˚A"), "Å"),
    (re.compile(r"(?<=\d)( ?)[◦∘˚]"), r"\1°"),
    # Some fonts have a control character for the space between words. Others mean a symbol by it,
    # and private codes mean something only inside the font that has them.
    (re.compile(rf"(?<=[^\W\d_]){CONTROL}(?=[^\W\d_])"), " "),
    (re.compile(rf"{CONTROL}|[\ue000-\uf8ff]"), UNREADABLE),
)


@dataclass(frozen=True)
class Paragraph:
    page: int
    text: str
    # The part of the paper it belongs to, such as "methods". See sections.py.
    section: str = FRONT
    is_heading: bool = False


def clean(raw_pages: list[str]) -> list[Paragraph]:
    """Rebuild the paragraphs of a paper from the lines on its pages."""
    pages = [_split_lines(page) for page in raw_pages]
    pages = _without_page_edges(pages)
    words = _count_words(pages)
    paragraphs = []
    section = FRONT
    for number, lines in enumerate(pages, start=1):
        for text, kind in _join_paragraphs(lines, words):
            section = kind or section
            paragraphs.append(Paragraph(number, text, section, is_heading=kind is not None))
    return paragraphs


def _split_lines(page: str) -> list[str]:
    page = unicodedata.normalize("NFC", page).translate(REPLACEMENTS)
    for wrong, right in SYMBOL_REPAIRS:
        page = wrong.sub(right, page)
    lines = (" ".join(line.split()) for line in page.splitlines())
    # Some PDFs put a space after every hyphen, as in "T- cell". Keep "pre- and post-test".
    return [re.sub(r"(?<=\w)- (?=\w)(?!(?:and|or|to)\b)", "-", line) for line in lines if line]


def _without_page_edges(pages: list[list[str]]) -> list[list[str]]:
    """Remove the journal name, authors and page number that repeat on every page."""
    seen = Counter(shape for lines in pages for shape in {_shape(line) for line in _edges(lines)})
    # Left and right pages often differ, so a line can repeat on fewer than half of the pages.
    enough = max(3, len(pages) // 4)

    def repeats(line: str) -> bool:
        return line.isdigit() or seen[_shape(line)] >= enough

    cleaned = []
    for lines in pages:
        middle = lines[EDGE_LINES:-EDGE_LINES]
        if len(lines) <= 2 * EDGE_LINES:
            cleaned.append([line for line in lines if not repeats(line)])
            continue
        top = [line for line in lines[:EDGE_LINES] if not repeats(line)]
        bottom = [line for line in lines[-EDGE_LINES:] if not repeats(line)]
        cleaned.append(top + middle + bottom)
    return cleaned


def _edges(lines: list[str]) -> list[str]:
    return lines[:EDGE_LINES] + lines[-EDGE_LINES:]


def _shape(line: str) -> str:
    """Page numbers change from page to page, so "Smith et al. 12" and "Smith et al. 13" match."""
    return re.sub(r"\d+", "0", line).casefold()


def _count_words(pages: list[list[str]]) -> Counter[str]:
    """Count the words that are printed whole, not cut in half at the end of a line."""
    words: Counter[str] = Counter()
    for lines in pages:
        for before, line in zip(["", *lines], lines, strict=False):
            found = re.findall(r"\w+(?:-\w+)*-?", line.casefold())
            if before.endswith("-"):
                found = found[1:]
            words.update(word for word in found if not word.endswith("-"))
    return words


def _join_paragraphs(lines: list[str], words: Counter[str]) -> list[tuple[str, str | None]]:
    """Join lines into paragraphs. Each comes with the kind of heading it is, or None."""
    if not lines:
        return []
    # Tables and figures have many short lines, so the longer lines show how wide the text is.
    lengths = sorted(len(line) for line in lines)
    full_line = lengths[len(lengths) * 3 // 4] * SHORT_LINE
    paragraphs = [(lines[0], heading_kind(lines[0], ""))]
    for before, line in zip(lines, lines[1:], strict=False):
        text, before_kind = paragraphs[-1]
        kind = heading_kind(line, before)
        if (
            kind is not None
            or before_kind is not None
            or _starts_paragraph(before, line, full_line)
        ):
            paragraphs.append((line, kind))
        else:
            paragraphs[-1] = (join_lines(text, line, words), None)
    return paragraphs


def _starts_paragraph(before: str, line: str, full_line: float) -> bool:
    if re.match(r"[•▪●■◦]|(?:fig(?:ure|\.)|table) ?\d+\b", line, re.IGNORECASE):
        return True
    if len(before) >= full_line or not (line[0].isupper() or line[0].isdigit()):
        return False
    # A short line ends a paragraph, or it is a heading.
    return before[-1] in ".?!:)]" or before[-1] not in ",;-–(" and before[0].isalnum()


def join_lines(first: str, second: str, words: Counter[str]) -> str:
    """Join two lines. If a word was cut in half, look at how the paper writes it elsewhere."""
    cut = re.search(r"([\w-]*\w)-$", first)
    rest = re.match(r"\w+(?:-\w+)*", second)
    if not cut or not rest:
        # A web address can also be cut, after a slash.
        return first + second if first.endswith("/") else f"{first} {second}"

    start, end = cut[1].casefold(), rest[0].casefold()
    whole, with_hyphen = words[start + end], words[f"{start}-{end}"]
    if whole != with_hyphen:
        remove_hyphen = whole > with_hyphen
    else:
        # The paper does not tell. "second-" and "generation" are words of their own, so they keep
        # the hyphen. "ob-" and "jective" are not, so they become one word.
        both_are_words = all(len(half) > 3 and words[half] for half in (start, end))
        letters_only = start.isalpha() and rest[0][0].islower()
        remove_hyphen = letters_only and not both_are_words
    return first[:-1] + second if remove_hyphen else first + second
