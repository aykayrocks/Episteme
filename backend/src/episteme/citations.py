"""Citations: write papers in the formats that word processors and reference managers understand.

Everything comes from what OpenAlex says about a paper. The AI is not involved, because it could
make up a page number.
"""

import re
import unicodedata
from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from episteme.errors import SourceError
from episteme.models import Paper
from episteme.openalex import MOST_IDS, OpenAlex
from episteme.people import person_of

# What each format calls the kinds of paper that OpenAlex knows. Every other kind is "other".
BIBTEX_KINDS = {
    "article": "article",
    "review": "article",
    "letter": "article",
    "editorial": "article",
    "conference-paper": "inproceedings",
    "book-chapter": "incollection",
    "book": "book",
    "dissertation": "phdthesis",
}
RIS_KINDS = {
    "article": "JOUR",
    "review": "JOUR",
    "letter": "JOUR",
    "editorial": "JOUR",
    "conference-paper": "CPAPER",
    "book-chapter": "CHAP",
    "book": "BOOK",
    "dissertation": "THES",
    "preprint": "UNPB",
}
# Where BibTeX expects the name of the journal, the conference or the university.
BIBTEX_VENUES = {
    "article": "journal",
    "inproceedings": "booktitle",
    "incollection": "booktitle",
    "book": "publisher",
    "phdthesis": "school",
}
BIBTEX_SIGNS = {
    "\\": r"\textbackslash{}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
    "{": r"\{",
    "}": r"\}",
    **{sign: f"\\{sign}" for sign in "&%$#_"},
}
# Small words that belong to the family name, as in "Ludwig van Beethoven".
NAME_PARTICLES = {"van", "von", "der", "den", "de", "del", "della", "di", "da", "dos", "du"}
NAME_PARTICLES |= {"la", "le", "ten", "ter", "bin", "ibn", "al", "el"}
# These are also common with a capital, as in "Vittorio De Sica". "Van" is not here, because it is a
# middle name in Vietnamese.
CAPITAL_PARTICLES = {"De", "Del", "Della", "Di", "Dos", "Al", "El"}
NAME_SUFFIXES = {"jr", "sr", "ii", "iii", "iv"}
# APA names up to 20 authors. After that it names 19, then the last one.
MOST_APA_AUTHORS = 20

router = APIRouter()


class CitationForm(BaseModel):
    paper_ids: Annotated[list[int], Field(min_length=1, max_length=5000)]
    format: Literal["apa", "bibtex", "ris"]


class CitationReply(BaseModel):
    text: str
    # The titles of papers whose authors or year we do not know.
    incomplete: list[str]
    # Set when OpenAlex could not be asked for volumes and page numbers.
    problem: str | None


@router.post("/api/citations")
def cite(form: CitationForm, request: Request) -> CitationReply:
    """Write the citations. This changes nothing that the user can see."""
    with person_of(request).session() as session:
        found = session.scalars(select(Paper).where(Paper.id.in_(form.paper_ids)))
        by_id = {paper.id: paper for paper in found}
        papers = [by_id[id_] for id_ in dict.fromkeys(form.paper_ids) if id_ in by_id]
        problem = _find_missing_details(session, request.app.state.openalex, papers)
        return CitationReply(
            text=FORMATS[form.format](papers),
            incomplete=[one.title for one in papers if not one.authors or not one.year],
            problem=problem,
        )


def _find_missing_details(session: Session, openalex: OpenAlex, papers: list[Paper]) -> str | None:
    """Ask OpenAlex about papers that were stored before Episteme kept these details.

    A citation without a volume is still useful, so a failure only gives a message.
    """
    missing = [one for one in papers if one.publication is None and one.openalex_id]
    for start in range(0, len(missing), MOST_IDS):
        some = missing[start : start + MOST_IDS]
        try:
            records = openalex.find_all([one.openalex_id for one in some if one.openalex_id])
        except SourceError as error:
            return str(error)
        known = {record.openalex_id: record.publication for record in records}
        for paper in some:
            paper.publication = known.get(paper.openalex_id or "", {})
        session.commit()
    return None


def write_bibtex(papers: list[Paper]) -> str:
    used: set[str] = set()
    return "\n\n".join(_bibtex_entry(paper, _bibtex_key(paper, used)) for paper in papers) + "\n"


def _bibtex_entry(paper: Paper, key: str) -> str:
    details = paper.publication or {}
    kind = BIBTEX_KINDS.get(details.get("type", ""), "misc")
    first, last = details.get("first_page"), details.get("last_page")
    names = [", ".join(filter(None, split_name(name))) for name in paper.authors]
    fields = {
        "author": " and ".join(_bibtex_text(name) for name in names),
        # The second pair of braces keeps capitals, as in "DNA". Some styles remove them.
        "title": f"{{{_bibtex_text(paper.title)}}}",
        BIBTEX_VENUES.get(kind, "howpublished"): _bibtex_text(paper.venue),
        "year": str(paper.year or ""),
        "volume": _bibtex_text(details.get("volume")),
        "number": _bibtex_text(details.get("issue")),
        "pages": _bibtex_text(f"{first}--{last}" if last and last != first else first),
        "doi": paper.doi,
        "url": _link(paper),
        "note": "Retracted" if paper.is_retracted else "",
    }
    lines = [f"  {name} = {{{value}}}," for name, value in fields.items() if value]
    return "\n".join([f"@{kind}{{{key},", *lines, "}"])


def _bibtex_key(paper: Paper, used: set[str]) -> str:
    """A short name to cite the paper by, such as "smith2020sleep". No two are the same."""
    family = split_name(paper.authors[0])[0] if paper.authors else ""
    words = [_ascii(word) for word in paper.title.split()]
    word = next((one for one in words if len(one) > 3), "")
    start = f"{_ascii(family)}{paper.year or ''}{word}"
    if not re.search("[a-z]", start):
        start = f"paper{paper.id}"  # Such as a title and an author in Chinese.
    key, number = start, 2
    while key in used:
        key, number = f"{start}-{number}", number + 1
    used.add(key)
    return key


def _ascii(text: str) -> str:
    plain = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub("[^a-z0-9]", "", plain.lower())


def _bibtex_text(text: str | None) -> str:
    return "".join(BIBTEX_SIGNS.get(sign, sign) for sign in _one_line(text))


def write_ris(papers: list[Paper]) -> str:
    return "\r\n".join(_ris_entry(paper) for paper in papers)


def _ris_entry(paper: Paper) -> str:
    details = paper.publication or {}
    first, last = details.get("first_page"), details.get("last_page")
    lines = [
        ("TY", RIS_KINDS.get(details.get("type", ""), "GEN")),
        *(("AU", ", ".join(filter(None, split_name(name)))) for name in paper.authors),
        ("TI", paper.title),
        ("T2", paper.venue),
        ("PY", str(paper.year or "")),
        ("VL", details.get("volume")),
        ("IS", details.get("issue")),
        ("SP", first),
        ("EP", last if last != first else ""),
        ("DO", paper.doi),
        ("UR", _link(paper)),
        ("N1", "Retracted" if paper.is_retracted else ""),
    ]
    written = [f"{name}  - {_one_line(value)}\r\n" for name, value in lines if value]
    return "".join(written) + "ER  - \r\n"


def write_apa(papers: list[Paper]) -> str:
    """Write a list of references in the style of the APA, in alphabetical order."""
    return "\n\n".join(sorted((_apa_reference(paper) for paper in papers), key=str.casefold))


def _apa_reference(paper: Paper) -> str:
    details = paper.publication or {}
    kind = details.get("type")
    year = f"({paper.year or 'n.d.'})."
    title = _one_line(paper.title)
    venue = _one_line(paper.venue)
    first, last = details.get("first_page"), details.get("last_page")
    pages = f"{first}–{last}" if last and last != first else first or ""

    if kind == "dissertation":
        title += f" [Dissertation, {venue}]" if venue else " [Dissertation]"
        place = ""
    elif kind in {"conference-paper", "book-chapter"}:
        inside = f" ({'pp.' if '–' in pages else 'p.'} {pages})" if pages else ""
        place = f"In {venue}{inside}" if venue else ""
    else:
        issue = f"({details['issue']})" if details.get("issue") else ""
        place = ", ".join(filter(None, [venue, f"{details.get('volume') or ''}{issue}", pages]))
    # Without an author, the title comes first.
    start = [_apa_authors(paper.authors), year, _stop(title)]
    if not paper.authors:
        start = [_stop(title), year]
    return " ".join(filter(None, [*start, _stop(place), _link(paper)]))


def _apa_authors(authors: list[str]) -> str:
    names = [_apa_name(name) for name in authors]
    if len(names) > MOST_APA_AUTHORS:
        return _stop(f"{', '.join(names[: MOST_APA_AUTHORS - 1])}, … {names[-1]}")
    if len(names) > 1:
        return _stop(f"{', '.join(names[:-1])}, & {names[-1]}")
    return _stop("".join(names))


def _apa_name(name: str) -> str:
    """Turn "Jean-Paul van Dam" into "van Dam, J.-P."."""
    family, given = split_name(name)
    initials = [
        "-".join(f"{part[0].upper()}." for part in word.split("-") if part)
        for word in re.split(r"[\s.]+", given)
        if word.strip("-")
    ]
    return ", ".join(filter(None, [family, " ".join(initials)]))


def split_name(name: str) -> tuple[str, str]:
    """Split a name into the family name and the rest.

    OpenAlex gives only the whole name, so this is a guess: the last word is the family name. It is
    wrong for a family name of two words, such as "García Márquez". The page asks the user to check.
    """
    # Some journals send names in capitals. A shorter word could be initials, such as "JRR".
    name = " ".join(
        word.title() if len(word) > 3 and word.isupper() and "." not in word else word
        for word in _one_line(name).split()
    )
    if "," in name:
        family, given = name.split(",", 1)
        return family.strip(), given.strip()
    words = name.split()
    end = len(words)
    if end > 2 and words[-1].strip(".").lower() in NAME_SUFFIXES:
        end -= 1
    start = max(end - 1, 0)
    while start > 1 and words[start - 1] in NAME_PARTICLES | CAPITAL_PARTICLES:
        start -= 1
    return " ".join(words[start:]), " ".join(words[:start])


def _link(paper: Paper) -> str:
    return f"https://doi.org/{paper.doi}" if paper.doi else paper.url or ""


def _stop(text: str) -> str:
    """End with one full stop, unless the text already ends like a sentence."""
    return text if not text or text[-1] in ".?!" else f"{text}."


def _one_line(text: str | None) -> str:
    return " ".join((text or "").split())


FORMATS: dict[str, Callable[[list[Paper]], str]] = {
    "apa": write_apa,
    "bibtex": write_bibtex,
    "ris": write_ris,
}
