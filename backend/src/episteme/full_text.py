"""Finding the free full text of a paper online, so that the user need not download it.

OpenAlex knows where free copies are. We try them one by one and keep the first PDF that really is
this paper. Many publishers turn programs away, even from free papers. OpenAlex keeps copies of many
of those, for users with a free key. If all of that fails, the abstract has to do, or the user
downloads the PDF in the browser and uploads it.
"""

import hashlib
import logging
import re
from collections.abc import Iterator
from pathlib import Path
from time import monotonic
from urllib.parse import urlsplit

import httpx2
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from episteme.errors import SourceError
from episteme.models import Paper
from episteme.openalex import OpenAlex
from episteme.pdf import is_title_near_start, letters, read_clues
from episteme.uploads import LARGEST_PDF, save_file

MOST_COPIES = 4
MOST_SECONDS = 60  # For one paper, however many copies there are.
# PubMed Central turns programs away from its website, and offers them this place instead.
PMC = "https://pmc-oa-opendata.s3.amazonaws.com"
PMC_ID = re.compile(r"(?:ncbi\.nlm\.nih\.gov|europepmc\.org)/.*?(?:PMC|articles/)(\d+)", re.I)

log = logging.getLogger(__name__)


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

    def fetch(self, engine: Engine, folder: Path, paper_id: int) -> None:
        """Download the free copy of a paper that has no PDF yet, or remember that we got none."""
        # Downloading can take a minute, so the database must not stay open in the meantime.
        with Session(engine) as session:
            paper = session.get(Paper, paper_id)
            if paper is None or paper.full_text not in {"online", "refused"}:
                return
            openalex_id, title, known = paper.openalex_id, paper.title, paper.pdf_url
        assert openalex_id and known
        content = self._find(openalex_id, title, known)

        file_hash = hashlib.sha256(content).hexdigest() if content else None
        with Session(engine) as session:
            paper = session.get(Paper, paper_id)
            # The user may have removed the paper or uploaded a PDF while we were busy.
            if paper is None or paper.file_hash:
                return
            is_taken = session.scalar(select(Paper.id).where(Paper.file_hash == file_hash))
            if content is None or file_hash is None or is_taken:
                paper.has_looked_online = True
            else:
                save_file(folder, file_hash, content)
                paper.file_hash = file_hash
                paper.file_name = f"{openalex_id}.pdf"
                paper.is_file_found = True
            session.commit()

    def _find(self, openalex_id: str, title: str, known: str) -> bytes | None:
        try:
            links, is_kept = self._openalex.find_copies(openalex_id)
        except SourceError:
            links, is_kept = [], False
        links = links or [known]
        # The free place of PubMed Central always answers, so it goes first.
        numbers = [match[1] for link in links if (match := PMC_ID.search(link))]
        end = monotonic() + MOST_SECONDS
        for link in [*(f"PMC{one}" for one in dict.fromkeys(numbers)), *links][:MOST_COPIES]:
            if monotonic() > end:
                break
            if content := self._try(link, title, end):
                return content
        # This one takes from the user's free OpenAlex allowance, so it goes last.
        if is_kept and (address := self._openalex.own_copy(openalex_id)):
            return self._try(address, title, monotonic() + MOST_SECONDS)
        return None

    def _try(self, link: str, title: str, end: float) -> bytes | None:
        host = urlsplit(link).hostname or link  # The rest of a link can hold a key.
        try:
            address = self._find_in_pmc(link, title) if link.startswith("PMC") else link
            content = self._download(address, end) if address else None
        except (httpx2.HTTPError, httpx2.InvalidURL, ValueError) as error:
            log.info("No free copy at %s: %s", host, type(error).__name__)
            return None
        if content is None:
            log.info("No free copy at %s: it gave no PDF", host)
            return None
        if link.startswith("PMC"):
            return content  # We have checked the title already.
        # A link can lead to another paper, a supplement or a whole journal. In some PDFs the title
        # is drawn last, so that it comes late in the text. The file's properties can have it too.
        clues = read_clues(content, "")
        is_right = is_title_near_start(title, clues.text) or letters(title) == letters(clues.title)
        return content if is_right else None

    def _find_in_pmc(self, number: str, title: str) -> str | None:
        reply = self._client.get(f"{PMC}/metadata/{number}.1.json")
        if reply.status_code != 200:
            return None
        about = reply.json()
        if letters(about.get("title") or "") != letters(title):
            return None
        place = about.get("pdf_url") or ""  # Such as s3://pmc-oa-opendata/PMC1.1/PMC1.1.pdf
        return place.replace("s3://pmc-oa-opendata", PMC, 1) if place.startswith("s3://") else None

    def _download(self, address: str, end: float) -> bytes | None:
        with self._client.stream("GET", address) as reply:
            if reply.status_code != 200:
                return None
            content = bytearray()
            for piece in _limited(reply.iter_bytes(), end):
                content += piece
                # Often the answer is a web page that asks whether you are a person.
                if len(content) >= 1024 and b"%PDF-" not in content[:1024]:
                    return None
                if len(content) > LARGEST_PDF:
                    return None
        return bytes(content) if b"%PDF-" in content[:1024] else None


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
