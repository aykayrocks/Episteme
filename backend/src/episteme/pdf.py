"""Reading a PDF on this computer to work out which paper it is. Nothing here goes online."""

import html
import io
import logging
import re
import unicodedata
from dataclasses import dataclass
from pathlib import PurePath

from pypdf import PdfReader

from episteme.links import ARXIV_ID, DOI, arxiv_doi, clean_doi

# Some files start with a cover page, so the paper's own first page can be the second one.
PAGES_TO_READ = 2
MOST_DOIS = 5
# How far into the text a paper's own title can be. Titles in the reference list come later.
OPENING_LETTERS = 3000

# pypdf writes a warning for every small fault in a file. Most PDFs have some.
logging.getLogger("pypdf").setLevel(logging.ERROR)


@dataclass(frozen=True)
class PdfClues:
    """What a PDF says about itself."""

    # The paper's own DOI is usually here, sometimes next to the DOIs of papers it mentions.
    dois: list[str]
    text: str
    title: str


def read_clues(content: bytes, file_name: str) -> PdfClues:
    properties, pages = _read(content)
    text = "\n".join(pages)

    found = [clean_doi(match[0]) for match in DOI.finditer(properties.get("all", ""))]
    # arXiv prints "arXiv:1706.03762v7" along the side of the first page.
    for match in re.finditer(r"arXiv:\s*(\S+)", text):
        if number := ARXIV_ID.match(match[1]):
            found.append(arxiv_doi(number[0]))
    found += [clean_doi(match[0]) for match in DOI.finditer(text)]

    return PdfClues(
        dois=list(dict.fromkeys(found))[:MOST_DOIS],
        text=text,
        title=_guess_title(properties.get("title", ""), file_name),
    )


def is_title_near_start(title: str, text: str) -> bool:
    """Check that a PDF's text really begins with this title.

    PDFs break lines and join letters in odd places, so only letters and digits are compared.
    """
    wanted = letters(title)
    return bool(wanted) and wanted in letters(text)[: OPENING_LETTERS + len(wanted)]


def letters(text: str) -> str:
    """Keep only letters and digits, in lower case and without accents."""
    simple = unicodedata.normalize("NFKD", text).casefold()
    return "".join(letter for letter in simple if letter.isalnum())


def _read(content: bytes) -> tuple[dict[str, str], list[str]]:
    """Return the file's properties and the text of its first pages, as far as they can be read."""
    properties: dict[str, str] = {}
    pages: list[str] = []
    # Damaged and locked files make pypdf fail in many different ways. The user can still keep
    # such a file, so we carry on with whatever we could read.
    try:
        reader = PdfReader(io.BytesIO(content))
        if details := reader.metadata:
            properties["title"] = str(details.get("/Title") or "")
            properties["all"] = "\n".join(str(value) for value in details.values())
        for page in reader.pages[:PAGES_TO_READ]:
            pages.append(page.extract_text())
    except Exception as error:
        logging.getLogger(__name__).warning("Could not read all of a PDF: %r", error)
    return properties, pages


def _guess_title(title: str, file_name: str) -> str:
    title = " ".join(html.unescape(title).split())
    # Word processors often leave a file name here, such as "Microsoft Word - final2.docx".
    is_real = " " in title and not re.search(
        r"^microsoft word|\.(docx?|tex|pdf|indd)$", title, re.I
    )
    return title if is_real else PurePath(file_name).stem.replace("_", " ").strip() or "Untitled"
