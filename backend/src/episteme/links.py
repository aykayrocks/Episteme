"""Working out what the user typed: a link, an identifier, or words to search for.

We only read the text of a link. Episteme never opens the page behind it.
"""

import re
from dataclasses import dataclass
from urllib.parse import parse_qs, unquote, urlsplit

DOI = re.compile(r"10\.\d{4,9}/[^\s\"<>?#&]+", re.IGNORECASE)
# In a link, "?", "#" and "&" end the DOI. In other text a DOI goes on until the next space.
DOI_IN_TEXT = re.compile(r"\b10\.\d{4,9}/\S+", re.IGNORECASE)
ARXIV_ID = re.compile(r"(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?/\d{7})(?=v\d+|\.pdf|$|\W)", re.I)
OPENALEX_ID = re.compile(r"W\d{4,}", re.IGNORECASE)

# Websites whose links hold a paper's number: the site, where the number is, and the ID it gives.
SITES = [
    ("pubmed.ncbi.nlm.nih.gov", r"^/(\d+)", "pmid", "{}"),
    ("ncbi.nlm.nih.gov", r"^/pubmed/(\d+)", "pmid", "{}"),
    ("ncbi.nlm.nih.gov", r"(PMC\d+)", "pmcid", "{}"),
    ("europepmc.org", r"/MED/(\d+)", "pmid", "{}"),
    ("europepmc.org", r"(PMC\d+)", "pmcid", "{}"),
    ("nature.com", r"^/articles/([\w-]+)", "doi", "10.1038/{}"),
    # ACL papers from before 2020 look like P17-2067, and newer ones like 2023.acl-long.1.
    ("aclanthology.org", r"^/([\w.-]+?)(?:\.pdf)?/?$", "doi", "10.18653/v1/{}"),
    ("aclweb.org", r"^/anthology/([\w.-]+?)(?:\.pdf)?/?$", "doi", "10.18653/v1/{}"),
    ("jstor.org", r"^/stable/(?:pdf/)?(\d+)", "doi", "10.2307/{}"),
    ("bmj.com", r"^/content/\d+/(bmj\.\w+)", "doi", "10.1136/{}"),
    ("thelancet.com", r"/PII(S[\d()X-]+)", "doi", "10.1016/{}"),
    ("pubs.rsc.org", r"/articles?(?:landing|html|pdf)/\d+/\w+/(\w+)", "doi", "10.1039/{}"),
    ("hindawi.com", r"^/journals/\w+/(\d{4}/\d+)", "doi", "10.1155/{}"),
    ("elifesciences.org", r"^/articles/(\d+)", "doi", "10.7554/elife.{}"),
    ("nber.org", r"^/papers/(w\d+)", "doi", "10.3386/{}"),
    ("zenodo.org", r"^/records?/(\d+)", "doi", "10.5281/zenodo.{}"),
]
ARXIV_READERS = ("arxiv.org", "ar5iv.org", "alphaxiv.org", "huggingface.co")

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

    if match := re.fullmatch(r"arxiv:\s*(\S+)(?:\s+\[[\w.-]+\])?", text, re.IGNORECASE):
        return _arxiv(match[1])
    if match := re.fullmatch(r"arxiv\s+(\S*\d{4}\S*)", text, re.IGNORECASE):
        return _arxiv(match[1])
    if re.fullmatch(r"\d{4}\.\d{4,5}(v\d+)?", text):
        return _arxiv(text)
    if match := re.fullmatch(r"pmid:?\s*(\d+)", text, re.IGNORECASE):
        return Identifier("pmid", match[1])
    if match := re.fullmatch(r"(?:pmcid:?\s*)?(PMC\d+)", text, re.IGNORECASE):
        return Identifier("pmcid", match[1].upper())
    if re.fullmatch(r"W\d{6,}", text, re.IGNORECASE):
        return Identifier("openalex", text.upper())
    # A whole reference often ends with the DOI of its paper.
    if match := DOI_IN_TEXT.search(text):
        return Identifier("doi", clean_doi(match[0]))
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

    if re.fullmatch(r"google(\.[a-z]+)+", host) and path == "/url":
        # Google puts its own address around the links in its results.
        return _read_link((query.get("q") or query.get("url") or [""])[0])

    if host in {"doi.org", "dx.doi.org"} and path.startswith("/10."):
        return Identifier("doi", clean_doi(path[1:]))
    if any(_is_site(host, site) for site in ARXIV_READERS) and (
        match := re.match(r"/(?:abs|pdf|html|papers|overview)/(.+)", path, re.IGNORECASE)
    ):
        return _arxiv(match[1])
    if _is_site(host, "openalex.org") and (match := OPENALEX_ID.search(path + parts.fragment)):
        return Identifier("openalex", match[0].upper())
    if host == "papers.ssrn.com" and (number := query.get("abstract_id", [""])[0]).isdecimal():
        return Identifier("doi", f"10.2139/ssrn.{number}")
    for site, place, kind, pattern in SITES:
        if _is_site(host, site) and (match := re.search(place, path, re.IGNORECASE)):
            value = pattern.format(match[1])
            return Identifier(kind, clean_doi(value) if kind == "doi" else value.upper())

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
