"""Working out what the user typed: a link, an identifier, or words to search for.

We only read the text of a link. Episteme never opens the page behind it.
"""

import re
from dataclasses import dataclass
from urllib.parse import parse_qs, unquote, urlsplit

DOI = re.compile(r"10\.\d{4,9}/[^\s\"<>?#&]+", re.IGNORECASE)
ARXIV_ID = re.compile(r"(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?/\d{7})(?=v\d+|\.pdf|$|\W)", re.I)
OPENALEX_ID = re.compile(r"W\d{4,}", re.IGNORECASE)

NO_ID_IN_LINK = (
    "This link does not contain the paper's ID, so Episteme cannot tell which paper it is. "
    "Paste the paper's title or its DOI instead."
)
SCHOLAR_LINK = (
    "Google Scholar does not let other programs read its pages. Open the paper from Google "
    "Scholar and paste that page's link, or paste the paper's title."
)


@dataclass(frozen=True)
class Identifier:
    """A name for exactly one paper, such as doi 10.18653/v1/p17-2067."""

    kind: str  # "doi", "pmid", "pmcid" or "openalex"
    value: str


@dataclass(frozen=True)
class Words:
    """A topic, a title or an author to search for."""

    text: str


class UnknownLink(ValueError):
    """The text is a link, but nothing in it says which paper it is."""


def read_input(text: str) -> Identifier | Words:
    """Decide what the text means. Raises UnknownLink for a link we cannot use."""
    text = " ".join(text.split())
    if re.match(r"https?://", text, re.IGNORECASE):
        return _read_link(text)
    if re.match(r"(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/\S+$", text, re.IGNORECASE):
        return _read_link(f"https://{text}")

    if match := re.fullmatch(r"(?:doi:\s*)?(10\.\d{4,9}/\S+)", text, re.IGNORECASE):
        return Identifier("doi", clean_doi(match[1]))
    if match := re.fullmatch(r"arxiv:\s*(\S+)", text, re.IGNORECASE):
        return _arxiv(match[1])
    if re.fullmatch(r"\d{4}\.\d{4,5}(v\d+)?", text):
        return _arxiv(text)
    if match := re.fullmatch(r"pmid:\s*(\d+)", text, re.IGNORECASE):
        return Identifier("pmid", match[1])
    return Words(text)


def clean_doi(text: str) -> str:
    """Write a DOI in one standard way, so that the same paper always matches itself."""
    doi = text.lower().rstrip(".,;:'\"”’*/")
    # A closing bracket belongs to the DOI only if the DOI also opened one.
    while doi.endswith((")", "]")) and doi.count("(") + doi.count("[") < (
        doi.count(")") + doi.count("]")
    ):
        doi = doi[:-1].rstrip(".,;:")
    return doi


def arxiv_doi(arxiv_id: str) -> str:
    """arXiv gives each of its papers a DOI made from the paper's number."""
    return f"10.48550/arxiv.{re.sub(r'v\d+$', '', arxiv_id).lower()}"


def _arxiv(text: str) -> Identifier:
    match = ARXIV_ID.match(text)
    if not match:
        raise UnknownLink(NO_ID_IN_LINK)
    return Identifier("doi", arxiv_doi(match[0]))


def _read_link(link: str) -> Identifier | Words:
    try:
        parts = urlsplit(link)
        host = (parts.hostname or "").removeprefix("www.")
    except ValueError as error:
        raise UnknownLink(NO_ID_IN_LINK) from error
    path = unquote(parts.path)
    query = parse_qs(parts.query)

    if re.fullmatch(r"scholar\.google(\.[a-z]+)+", host):
        # Some Scholar links carry the paper's own address or the words that were searched.
        if "url" in query:
            return _read_link(query["url"][0])
        if "q" in query:
            return read_input(query["q"][0])
        raise UnknownLink(SCHOLAR_LINK)

    if host in {"doi.org", "dx.doi.org"} and path.startswith("/10."):
        return Identifier("doi", clean_doi(path[1:]))
    if _is_site(host, "arxiv.org") and (
        match := re.match(r"/(?:abs|pdf|html)/(.+)", path, re.IGNORECASE)
    ):
        return _arxiv(match[1])
    if _is_site(host, "openalex.org") and (match := OPENALEX_ID.search(path + parts.fragment)):
        return Identifier("openalex", match[0].upper())
    if host == "pubmed.ncbi.nlm.nih.gov" and (match := re.match(r"/(\d+)", path)):
        return Identifier("pmid", match[1])
    if _is_site(host, "ncbi.nlm.nih.gov") and (match := re.search(r"PMC\d+", path, re.I)):
        return Identifier("pmcid", match[0].upper())
    if host == "nature.com" and (match := re.match(r"/articles/([\w-]+)", path)):
        return Identifier("doi", f"10.1038/{match[1].lower()}")
    if host == "aclanthology.org" and (match := re.match(r"/([\w.-]+?)(?:\.pdf)?/?$", path)):
        # ACL papers from before 2020 look like P17-2067, and newer ones like 2023.acl-long.1.
        return Identifier("doi", f"10.18653/v1/{match[1].lower()}")

    # Many publishers put the DOI in the address of the page.
    for text in (path, *(value for values in query.values() for value in values)):
        if match := DOI.search(text):
            return Identifier("doi", _doi_from_path(match[0], host))
    raise UnknownLink(NO_ID_IN_LINK)


def _doi_from_path(doi: str, host: str) -> str:
    """Remove what websites add after a DOI, such as /full or .pdf."""
    doi = re.sub(r"(/(full|pdf|epdf|abstract|html|meta|fulltext|summary))+/?$", "", doi, flags=re.I)
    doi = re.sub(r"\.(pdf|html?|full|abstract)+$", "", doi.rstrip("/"), flags=re.IGNORECASE)
    if host in {"biorxiv.org", "medrxiv.org"}:
        doi = re.sub(r"v\d+(\.full.*)?$", "", doi)
    return clean_doi(doi)


def _is_site(host: str, site: str) -> bool:
    return host == site or host.endswith(f".{site}")
