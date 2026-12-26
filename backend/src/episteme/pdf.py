"""Reading a PDF on this computer to work out which paper it is. Nothing here goes online."""

import html
import io
import logging
import re
import unicodedata
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path, PurePath

from pypdf import PageObject, PdfReader

from episteme.links import ARXIV_ID, DOI, arxiv_doi, clean_doi
from episteme.symbols import repair_fonts

# Some files start with a cover page, so the paper's own first page can be the second one.
PAGES_TO_READ = 2
MOST_DOIS = 5
MANY_GLUED_WORDS = 3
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


@dataclass(frozen=True)
class PdfFile:
    properties: dict[str, str]
    # The raw text of each page we read, in order.
    pages: list[str]
    page_count: int
    # True if one or more pages are missing, because they are damaged or the file is too long.
    is_partial: bool


def read_clues(content: bytes, file_name: str) -> PdfClues:
    file = read_pdf(content, PAGES_TO_READ)
    properties = file.properties
    text = "\n".join(file.pages)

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


def is_about(title: str, clues: PdfClues) -> bool:
    """Check that a PDF is the paper with this title.

    In some PDFs the title is drawn last, so that it comes late in the text. The file's properties
    can have it too.
    """
    return is_title_near_start(title, clues.text) or letters(title) == letters(clues.title)


def pdf_path(folder: Path, file_hash: str | None) -> Path | None:
    return folder / f"{file_hash}.pdf" if file_hash else None


def text_path(folder: Path, file_hash: str | None) -> Path | None:
    """Some papers have no PDF, but a text file from PubMed Central. See manuscript.py."""
    return folder / f"{file_hash}.xml" if file_hash else None


def delete_pdf(folder: Path, file_hash: str | None) -> None:
    for path in filter(None, (pdf_path(folder, file_hash), text_path(folder, file_hash))):
        # Windows refuses to delete a file that is open. An extra file does no harm.
        with suppress(OSError):
            path.unlink()


def letters(text: str) -> str:
    """Keep only letters and digits, in lower case and without accents."""
    simple = unicodedata.normalize("NFKD", text).casefold()
    return "".join(letter for letter in simple if letter.isalnum())


def read_pdf(content: bytes, most_pages: int) -> PdfFile:
    """Read a file's properties and the text of its first pages, as far as possible."""
    properties: dict[str, str] = {}
    pages: list[str] = []
    page_count = 0
    damaged_pages = 0
    # Damaged and locked files make pypdf fail in many different ways. The user can still keep
    # such a file, so we carry on with whatever we could read.
    try:
        reader = PdfReader(io.BytesIO(content))
        if details := reader.metadata:
            properties["title"] = str(details.get("/Title") or "")
            properties["all"] = "\n".join(str(value) for value in details.values())
        page_count = len(reader.pages)
        repair_fonts(reader, most_pages)
        for page in reader.pages[:most_pages]:
            try:
                pages.append(_read_page(page))
            except Exception as error:
                # One damaged page must not cost the user the pages after it.
                logging.getLogger(__name__).warning("Could not read a page of a PDF: %r", error)
                pages.append("")
                damaged_pages += 1
    except Exception as error:
        logging.getLogger(__name__).warning("Could not read all of a PDF: %r", error)
    is_partial = damaged_pages > 0 or len(pages) < page_count
    return PdfFile(properties, pages, page_count, is_partial)


def _read_page(page: PageObject) -> str:
    """Read one page. A PDF has no real spaces: they are guessed from the gaps between letters."""
    text = page.extract_text()
    glued = _count_glued_words(text)
    if glued < MANY_GLUED_WORDS:
        return text
    # The usual guess left "wordsgluedtogetherlikethis", so try again with smaller gaps.
    second_try = page.extract_text(space_width=200)
    return second_try if _count_glued_words(second_try) < glued else text


def _count_glued_words(text: str) -> int:
    return len(re.findall(r"[^\W\d_]{25,}", text))


def _guess_title(title: str, file_name: str) -> str:
    title = " ".join(html.unescape(title).split())
    # Word processors often leave a file name here, such as "Microsoft Word - final2.docx".
    is_real = " " in title and not re.search(
        r"^microsoft word|\.(docx?|tex|pdf|indd)$", title, re.I
    )
    return title if is_real else PurePath(file_name).stem.replace("_", " ").strip() or "Untitled"
