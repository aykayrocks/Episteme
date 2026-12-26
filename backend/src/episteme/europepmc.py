"""Everything Episteme knows about Europe PMC, a free index of papers in the life sciences.

We use it for one thing: the abstracts that OpenAlex does not have. Some large publishers do not let
OpenAlex show theirs.
"""

import logging
import re
from collections.abc import Iterable
from dataclasses import replace

import httpx2

from episteme.openalex import PaperRecord, plain_text

BASE_URL = "https://www.ebi.ac.uk/europepmc/webservices/rest"
NAME = "Europe PMC"

log = logging.getLogger(__name__)


class EuropePMC:
    def __init__(self, transport: httpx2.BaseTransport | None = None) -> None:
        self._client = httpx2.Client(
            base_url=BASE_URL,
            timeout=5,  # A search waits for this, and it is only an extra.
            headers={"User-Agent": "Episteme"},
            transport=transport,
        )

    def fill_in(self, records: list[PaperRecord]) -> list[PaperRecord]:
        """Add the abstracts that are missing, as far as Europe PMC has them.

        It asks about all papers at once. If Europe PMC is slow or down, the papers stay as they
        are, because a search without some abstracts is better than no search.
        """
        missing = [one.doi for one in records if one.doi and not one.abstract]
        if not missing:
            return records
        try:
            found = self._find_abstracts(missing)
        except (httpx2.HTTPError, ValueError, KeyError, AttributeError, TypeError) as error:
            log.warning("No abstracts from Europe PMC: %s", type(error).__name__)
            return records
        return [
            replace(one, abstract=found[one.doi.lower()], abstract_from=NAME)
            if one.doi and not one.abstract and one.doi.lower() in found
            else one
            for one in records
        ]

    def _find_abstracts(self, dois: Iterable[str]) -> dict[str, str]:
        # A quotation mark would end the DOI too early.
        query = " OR ".join(f'DOI:"{doi}"' for doi in dois if '"' not in doi)
        if not query:
            return {}
        response = self._client.get(
            "/search",
            params={"query": query, "format": "json", "resultType": "core", "pageSize": 100},
        )
        response.raise_for_status()
        papers = response.json()["resultList"]["result"]
        abstracts = {
            str(paper.get("doi")).lower(): _read_abstract(paper.get("abstractText"))
            for paper in papers
            if paper.get("abstractText")
        }
        return {doi: text for doi, text in abstracts.items() if text}


def _read_abstract(text: str) -> str | None:
    """Turn a heading such as <h4>Methods</h4> into "Methods:", and remove other formatting."""
    return plain_text(re.sub(r"<h4>(.*?):?\s*</h4>", r" \1: ", text))
