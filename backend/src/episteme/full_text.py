"""Finding the free full text of a paper online, so that the user need not download it.

OpenAlex knows where free copies are. We try them one by one and keep the first PDF that really is
this paper. Many publishers turn programs away, even from free papers. OpenAlex keeps copies of many
of those, for users with a free key. If all of that fails, the abstract has to do, or the user
downloads the PDF in the browser and uploads it.

The user can also open a free copy in the browser. Websites are down at times, so we first check
that the address we know answers, and otherwise look for another copy.
"""

import hashlib
import logging
import re
from collections.abc import Iterator
from time import monotonic
from urllib.parse import urlsplit

import httpx2
from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import select

from episteme.errors import SourceError, refuse
from episteme.files import LARGEST_PDF, FileText, is_pdf, read_file
from episteme.manuscript import read_manuscript
from episteme.models import Paper
from episteme.openalex import OpenAlex
from episteme.pdf import is_about, letters, read_clues
from episteme.people import Person, person_of

MOST_COPIES = 4
# In letters, without the subtitle. Many papers are just called "Introduction".
SHORTEST_TITLE = 20
MOST_SECONDS = 60  # For one paper, however many copies there are.
# The user is looking at an empty tab while we check the addresses.
SECONDS_TO_ANSWER = 8
MOST_SECONDS_TO_CHECK = 25
# PubMed Central turns programs away from its website, and offers them this place instead.
PMC = "https://pmc-oa-opendata.s3.amazonaws.com"
PMC_ID = re.compile(r"(?:ncbi\.nlm\.nih\.gov|europepmc\.org)/.*?(?:PMC|articles/)(\d+)", re.I)

TEXT_GONE = (
    "Episteme does not have the text of this PDF any more. "
    "If you still have the file, add it again."
)

log = logging.getLogger(__name__)
router = APIRouter()


class FreePdfReply(BaseModel):
    title: str
    # The address in OpenAlex.
    known: str
    # An address that works, which may be another one. None means that we found none.
    address: str | None


@router.get("/api/papers/{paper_id}/free-pdf")
def find_free_pdf(paper_id: int, request: Request) -> FreePdfReply:
    full_text: FullText = request.app.state.full_text
    with person_of(request).session() as session:
        paper = session.get(Paper, paper_id)
        if paper is None:
            raise refuse(404, "not_found", "This paper no longer exists. Search for it again.")
        openalex_id, title, known = paper.openalex_id, paper.title, paper.pdf_url
    if not openalex_id or not known:
        raise refuse(404, "no_free_pdf", "Episteme knows no free copy of this paper online.")
    address = full_text.find_address(openalex_id, known)
    return FreePdfReply(title=title, known=known, address=address)


class FullText:
    def __init__(self, openalex: OpenAlex, transport: httpx2.BaseTransport | None = None) -> None:
        self._openalex = openalex
        self._client = httpx2.Client(
            timeout=20,
            follow_redirects=True,
            max_redirects=8,
            # An honest name. Websites may refuse programs, and we accept that.
            headers={"User-Agent": "Episteme", "Accept": "application/pdf"},
            transport=transport,
            event_hooks={"request": [_refuse_private_address]},
        )

    def close(self) -> None:
        self._client.close()

    def read(self, person: Person, paper_id: int) -> FileText | None:
        """Get the text of the file that a paper has. None if there is none."""
        with person.session() as session:
            paper = session.get(Paper, paper_id)
            if paper is None or paper.file_hash is None:
                return None
            file_hash, is_found = paper.file_hash, paper.is_file_found
        text = person.shelf.read(file_hash)
        if text is None and person.is_online:
            # Papers from the time when the website kept PDFs in Google Drive have no text here.
            if not is_found:
                raise refuse(409, "text_gone", TEXT_GONE)
            text = self._fetch_again(person, paper_id, file_hash)
        return text

    def fetch(self, person: Person, paper_id: int) -> FileText | None:
        """Download the free copy of a paper that has no PDF yet, or remember that we got none."""
        # Downloading can take a minute, so the database must not stay open in the meantime.
        with person.session() as session:
            paper = session.get(Paper, paper_id)
            if paper is None or paper.full_text not in {"online", "refused"}:
                return None
            openalex_id, title, known = paper.openalex_id, paper.title, paper.pdf_url
        assert openalex_id and known
        content = self._find(openalex_id, title, known)

        file_hash = hashlib.sha256(content).hexdigest() if content else None
        text = read_file(content) if content else None
        with person.session() as session:
            paper = session.get(Paper, paper_id)
            # The user may have removed the paper or uploaded a PDF while we were busy.
            if paper is None or paper.file_hash:
                return None
            is_taken = session.scalar(select(Paper.id).where(Paper.file_hash == file_hash))
            if content is None or file_hash is None or is_taken:
                paper.has_looked_online = True
                text = None
            else:
                person.shelf.keep(session, file_hash, content, text)
                paper.file_hash = file_hash
                # Without a name, the page offers no link to the PDF.
                paper.file_name = f"{openalex_id}.pdf" if is_pdf(content) else None
                paper.is_file_found = True
            session.commit()
            return text

    def _fetch_again(self, person: Person, paper_id: int, file_hash: str) -> FileText | None:
        """Download a free copy once more, and this time keep its text."""
        with person.session() as session:
            paper = session.get(Paper, paper_id)
            if paper is None or not paper.openalex_id or not paper.pdf_url:
                return None
            openalex_id, title, known = paper.openalex_id, paper.title, paper.pdf_url
        content = self._find(openalex_id, title, known)
        if content is None:
            return None
        text = read_file(content)
        with person.session() as session:
            paper = session.get(Paper, paper_id)
            # The user may have removed the paper or added a PDF while we were busy.
            if paper and paper.file_hash == file_hash:
                # A website can change a few bytes each time, such as a date. The profile belongs to
                # the old fingerprint, so that one stays.
                person.shelf.keep(session, file_hash, content, text)
                paper.file_name = f"{openalex_id}.pdf" if is_pdf(content) else None
                session.commit()
        return text

    def find_address(self, openalex_id: str, known: str) -> str | None:
        """Find an address of a free copy that the user can open in the browser now."""
        end = monotonic() + MOST_SECONDS_TO_CHECK
        if self._answers(known):
            return known
        try:
            links, _ = self._openalex.find_copies(openalex_id)
        except SourceError:
            return None
        # The page of a paper in PubMed Central is one of these. It shows the whole paper.
        others = [link for link in links if link != known]
        for link in others[:MOST_COPIES]:
            if monotonic() > end:
                break
            if self._answers(link):
                return link
        return None

    def _answers(self, address: str) -> bool:
        """Tell whether a website works, without reading the file.

        Many websites refuse programs but let people in, so a refusal counts as an answer.
        """
        host = urlsplit(address).hostname
        try:
            with self._client.stream("GET", address, timeout=SECONDS_TO_ANSWER) as reply:
                status = reply.status_code
        except (httpx2.HTTPError, httpx2.InvalidURL, ValueError) as error:
            log.info("%s does not answer: %s", host, type(error).__name__)
            return False
        if status in {404, 410} or status >= 500:
            log.info("%s has a problem: it answered %s", host, status)
            return False
        return True

    def _find(self, openalex_id: str, title: str, known: str) -> bytes | None:
        try:
            links, is_kept = self._openalex.find_copies(openalex_id)
        except SourceError:
            links, is_kept = [], False
        links = links or [known]
        # The free place of PubMed Central always answers, so it goes first.
        numbers = [match[1] for link in links if (match := PMC_ID.search(link))]
        end = monotonic() + MOST_SECONDS
        in_pmc = [f"PMC{one}" for one in dict.fromkeys(numbers)]
        for link in [*in_pmc, *links][:MOST_COPIES]:
            if monotonic() > end:
                break
            if content := self._try(link, title, end):
                return content
        # A text has no pages to point to, so a PDF is better.
        for number in in_pmc[:1]:
            if content := self._get_manuscript(number, title):
                return content
        # This one takes from the user's free OpenAlex allowance, so it goes last.
        if is_kept and (address := self._openalex.own_copy(openalex_id)):
            return self._try(address, title, monotonic() + MOST_SECONDS)
        return None

    def _try(self, link: str, title: str, end: float) -> bytes | None:
        host = urlsplit(link).hostname or link  # The rest of a link can hold a key.
        try:
            address = self._find_in_pmc(link, title, "pdf_url") if link.startswith("PMC") else link
            content = self._download(address, end) if address else None
        except (httpx2.HTTPError, httpx2.InvalidURL, ValueError) as error:
            log.info("No free copy at %s: %s", host, type(error).__name__)
            return None
        if content is None:
            log.info("No free copy at %s: it gave no PDF", host)
            return None
        if link.startswith("PMC"):
            return content  # We have checked the title already.
        # A link can lead to another paper, a supplement or a whole journal.
        return content if is_about(title, read_clues(content, "")) else None

    def _get_manuscript(self, number: str, title: str) -> bytes | None:
        """PubMed Central has many authors' own versions only as text."""
        try:
            address = self._find_in_pmc(number, title, "xml_url")
            end = monotonic() + MOST_SECONDS
            content = self._download(address, end, b"<article") if address else None
        except (httpx2.HTTPError, httpx2.InvalidURL, ValueError) as error:
            log.info("No text of %s: %s", number, type(error).__name__)
            return None
        return content if content and read_manuscript(content) else None

    def _find_in_pmc(self, number: str, title: str, kind: str) -> str | None:
        reply = self._client.get(f"{PMC}/metadata/{number}.1.json")
        if reply.status_code != 200:
            return None
        about = reply.json()
        if not _is_same_title(about.get("title") or "", title):
            return None
        place = about.get(kind) or ""  # Such as s3://pmc-oa-opendata/PMC1.1/PMC1.1.pdf
        return place.replace("s3://pmc-oa-opendata", PMC, 1) if place.startswith("s3://") else None

    def _download(self, address: str, end: float, mark: bytes = b"%PDF-") -> bytes | None:
        with self._client.stream("GET", address) as reply:
            if reply.status_code != 200:
                return None
            content = bytearray()
            for piece in _limited(reply.iter_bytes(), end):
                content += piece
                # Often the answer is a web page that asks whether you are a person.
                if len(content) >= 1024 and mark not in content[:1024]:
                    return None
                if len(content) > LARGEST_PDF:
                    return None
        return bytes(content) if mark in content[:1024] else None


def _is_same_title(one: str, other: str) -> bool:
    """One of the two may leave out the subtitle."""
    short, long = sorted((letters(one), letters(other)), key=len)
    return short == long or (len(short) >= SHORTEST_TITLE and long.startswith(short))


def _limited(pieces: Iterator[bytes], end: float) -> Iterator[bytes]:
    """Stop a website that sends its file very slowly."""
    for piece in pieces:
        if monotonic() > end:
            raise ValueError("The download took too long.")
        yield piece


def _refuse_private_address(request: httpx2.Request) -> None:
    """Never let a link lead to this computer or another device in the user's home."""
    parts = urlsplit(str(request.url))
    host = parts.hostname or ""
    is_name = "." in host and not re.fullmatch(r"[\d.]+", host) and ":" not in host
    is_local = host.endswith((".local", ".localhost", ".internal", ".lan", ".home"))
    if parts.scheme not in {"http", "https"} or not is_name or is_local:
        raise ValueError("This address is not on the public internet.")
