"""Everything Episteme knows about OpenAlex, a free index of research papers.

The rest of the app only sees PaperRecord. Adding another source later, such as Crossref, means
writing another module like this one.
"""

import html
import re
import time
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any, Literal
from urllib.parse import quote, urlencode

import httpx2

from episteme.errors import Busy, KeyRefused, LimitReached, SearchesOver, SourceError
from episteme.links import Identifier, clean_doi

BASE_URL = "https://api.openalex.org"
PAGE_SIZE = 20
MOST_IDS = 100  # OpenAlex accepts no more IDs than this at once.
MOST_BY_MEANING = 50  # A search by meaning finds the closest papers, and never more than this.
LONGEST_MEANING = 1500  # OpenAlex refuses a search by meaning with more letters.
MOST_AT_ONCE = 200  # The most papers or groups in one reply. It costs the same as a small one.
FIELDS = (
    "id,doi,title,authorships,publication_year,primary_location,best_oa_location,locations,"
    "cited_by_count,is_retracted,abstract_inverted_index,topics,type,biblio,indexed_in"
)

Sort = Literal["best", "newest", "cited"]
SORTS: dict[Sort, str] = {"newest": "publication_date:desc", "cited": "cited_by_count:desc"}

# What the user can choose, and OpenAlex's names for it. A "|" means "or".
By = Literal["words", "meaning"]
Kind = Literal["article", "conference", "review", "preprint", "book", "thesis"]
KINDS: dict[Kind, str] = {
    "article": "article",
    "conference": "conference-paper",
    "review": "review",
    "preprint": "preprint",
    "book": "book|book-chapter",
    "thesis": "dissertation",
}
# Where OpenAlex found a paper. The user can ask for papers from some of these only. A paper can
# be in several, or in none of them.
Source = Literal["arxiv", "pubmed", "crossref"]
# OpenAlex also lists things that are not papers.
NOT_PAPERS = (
    "dataset",
    "paratext",
    "peer-review",
    "supplementary-materials",
    "software",
    "study-registration",
    "erratum",
    "retraction",
)


@dataclass(frozen=True)
class PaperRecord:
    """What an online source says about one paper, in our own format."""

    openalex_id: str
    doi: str | None
    title: str
    authors: list[str]
    year: int | None
    venue: str | None
    abstract: str | None
    url: str | None
    pdf_url: str | None
    free_url: str | None  # A web page with a free copy. Often there is one without a known PDF.
    cited_by_count: int | None
    is_retracted: bool
    field_ids: list[int]  # OpenAlex numbers its 26 fields from 11 to 36. The main one is first.
    publication: dict[str, str]  # Details for a citation. models.py lists them.
    indexed_in: list[str]  # OpenAlex's names for where it found the paper, such as "arxiv".
    abstract_from: str | None = None  # Set if the abstract is not from OpenAlex.


@dataclass(frozen=True)
class SearchResult:
    total: int
    records: list[PaperRecord]


@dataclass(frozen=True)
class SearchRequest:
    words: str
    year_from: int | None = None
    year_to: int | None = None
    author: str | None = None
    page: int = 1
    sort: Sort = "best"
    kind: Kind | None = None
    field: int | None = None
    has_pdf: bool = False
    has_abstract: bool = False
    sources: tuple[Source, ...] = ()  # In any of these. Empty means everywhere.
    in_abstracts: bool = False  # Look in titles and abstracts. "Best match" always does.


@dataclass(frozen=True)
class MeaningRequest:
    """A search for papers about the same thing, whatever words they use.

    It has only the filters that OpenAlex offers here. search.py applies the others.
    """

    text: str
    year_from: int | None = None
    year_to: int | None = None
    kind: Kind | None = None
    is_free: bool = False
    has_abstract: bool = False


@dataclass(frozen=True)
class Topic:
    """A topic that trends.py looks at: papers with all of these words in the title or abstract."""

    words: str
    year_from: int
    year_to: int
    field: int | None = None


@dataclass(frozen=True)
class TopicPaper:
    """What we need of a paper to count things in hundreds of them."""

    openalex_id: str
    title: str
    year: int
    abstract: str
    keywords: list[str]  # OpenAlex's own model chose these.
    cited_by_count: int


class OpenAlex:
    def __init__(
        self, read_key: Callable[[], str | None], transport: httpx2.BaseTransport | None = None
    ) -> None:
        self._read_key = read_key
        self.wait = 2.0  # Seconds before a report asks again. Tests set it to 0.
        self._client = httpx2.Client(
            base_url=BASE_URL,
            timeout=15,
            follow_redirects=True,
            headers={"User-Agent": "Episteme"},
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def search(self, request: SearchRequest) -> SearchResult:
        """Find papers about some words. OpenAlex filters and sorts all of its papers for us."""
        filters = [f"type:!{one}" for one in NOT_PAPERS]
        order: dict[str, str] = {}
        words = standard_words(request.words)
        # Without any words, OpenAlex would return every paper it has.
        _check_for_words(words)
        if request.sort == "best":
            # OpenAlex reads these signs as "any letters", and refuses many searches with them.
            order["search"] = re.sub(r"[?*]", " ", words).strip()
        else:
            # A normal search also finds papers that name the words only once, somewhere in the
            # text. Best match puts those last, but another order would put famous ones first.
            place = "title_and_abstract" if request.in_abstracts else "title"
            filters.append(f"{place}.search:{_words_only(words)}")
            order["sort"] = SORTS[request.sort]
        if request.sort == "newest":
            # Some papers have a wrong date, years from now.
            filters.append(f"to_publication_date:{date.today().isoformat()}")
        if request.kind:
            filters.append(f"type:{KINDS[request.kind]}")
        if request.field:
            # A paper can belong to three fields. Fake news detection is a social science first and
            # computer science second, and people look for it in both.
            filters.append(f"topics.field.id:{request.field}")
        if request.sources:
            filters.append(f"indexed_in:{'|'.join(request.sources)}")
        if request.has_pdf:
            filters += ["has_pdf_url:true", "open_access.is_oa:true"]
        if request.has_abstract:
            filters.append("has_abstract:true")
        if request.year_from:
            filters.append(f"publication_year:>{request.year_from - 1}")
        if request.year_to:
            filters.append(f"publication_year:<{request.year_to + 1}")
        if request.author and (name := _words_only(request.author)):
            filters.append(f"raw_author_name.search:{name}")
        reply = self._get(
            "/works",
            {
                **order,
                "filter": ",".join(filters),
                "page": request.page,
                "per-page": PAGE_SIZE,
                "select": FIELDS,
            },
        )
        if reply is None:
            raise SourceError("OpenAlex could not run this search. Try simpler words.")
        return SearchResult(
            total=reply["meta"]["count"], records=[read_work(work) for work in reply["results"]]
        )

    def search_by_meaning(self, request: MeaningRequest) -> SearchResult:
        """Find the papers whose meaning is closest to a text, the closest ones first.

        OpenAlex has turned the title and abstract of each paper into a list of numbers, called an
        embedding. Texts with a similar meaning get similar numbers. It does the same with our text
        and looks for the papers with the nearest numbers.
        """
        _check_for_words(request.text)
        filters = [f"type:!{one}" for one in NOT_PAPERS]
        if request.kind:
            filters.append(f"type:{KINDS[request.kind]}")
        if request.is_free:
            filters.append("open_access.is_oa:true")
        if request.has_abstract:
            filters.append("has_abstract:true")
        if request.year_from:
            filters.append(f"publication_year:>{request.year_from - 1}")
        if request.year_to:
            filters.append(f"publication_year:<{request.year_to + 1}")
        # OpenAlex allows one of these a second, and is sometimes too busy. So ask twice.
        reply = self._ask_patiently(
            "/works",
            {
                "search.semantic": request.text[:LONGEST_MEANING],
                "filter": ",".join(filters),
                "per-page": MOST_BY_MEANING,
                "select": FIELDS,
            },
            tries=2,
        )
        if reply is None:
            raise SourceError("OpenAlex could not run this search. Try other words.")
        records = [read_work(work) for work in reply["results"]]
        return SearchResult(total=len(records), records=records)

    def find(self, identifier: Identifier) -> PaperRecord | None:
        """Look up one paper by its identifier. Returns None if OpenAlex does not have it."""
        name = identifier.value
        if identifier.kind != "openalex":
            name = f"{identifier.kind}:{name}"
        work = self._get(f"/works/{quote(name, safe=':/')}", {"select": FIELDS})
        return read_work(work) if work else None

    def find_copies(self, openalex_id: str) -> tuple[list[str], bool]:
        """List the addresses where a free copy of the paper may be, the best one first.

        Also tells whether OpenAlex keeps a copy itself.
        """
        fields = {"select": "best_oa_location,locations,has_content"}
        work = self._get(f"/works/{openalex_id}", fields) or {}
        places = [work.get("best_oa_location"), *(work.get("locations") or [])]
        free = [one for one in places if one and one.get("is_oa")]
        links = [one.get("pdf_url") for one in free]
        # PubMed Central often has only a web page here, but we can find its PDF.
        links += [one.get("landing_page_url") for one in free if "PMC" in str(one)]
        is_kept = bool((work.get("has_content") or {}).get("pdf"))
        return list(dict.fromkeys(filter(None, map(_web_link, links)))), is_kept

    def own_copy(self, openalex_id: str) -> str | None:
        """The address of OpenAlex's own copy of a PDF. Never log it, because it has the key in it.

        Without a key there is none. Each download takes about 1% of a free key's day.
        """
        key = self._read_key()
        address = f"https://content.openalex.org/works/{openalex_id}.pdf"
        return f"{address}?{urlencode({'api_key': key})}" if key else None

    def find_references(self, openalex_id: str) -> SearchResult:
        """Find the papers that a paper cites, the best known ones first."""
        work = self._get(f"/works/{openalex_id}", {"select": "referenced_works"}) or {}
        ids = [link.rsplit("/", 1)[-1] for link in work.get("referenced_works") or []]
        if not ids:
            return SearchResult(total=0, records=[])
        return SearchResult(total=len(ids), records=self.find_all(ids[:MOST_IDS])[:50])

    def find_all(self, openalex_ids: list[str]) -> list[PaperRecord]:
        """Look up at most MOST_IDS papers at once, the most cited ones first."""
        reply = self._get(
            "/works",
            {
                "filter": f"openalex:{'|'.join(openalex_ids)}",
                "sort": SORTS["cited"],
                "per-page": MOST_IDS,
                "select": FIELDS,
            },
        )
        return [read_work(one) for one in reply["results"]] if reply else []

    def count_topic(
        self,
        topic: Topic,
        by: Literal["year", "country"],
        things: Iterable[tuple[str, ...]] = (),
    ) -> dict[str, int]:
        """Count all papers about a topic for each year, or for each country of their authors.

        With things, a paper must also mention all of them, by any of their names.
        """
        also = [f"title_and_abstract.search:({_any_of(names)})" for names in things]
        groups = {"year": "publication_year", "country": "authorships.countries"}
        reply = self._ask_about(topic, {"group_by": groups[by], "per-page": MOST_AT_ONCE}, also)
        return {
            str(one["key"] if by == "year" else one["key_display_name"]): one["count"]
            for one in reply["group_by"]
            if not str(one["key"]).endswith("unknown")
        }

    def read_topic(self, topic: Topic) -> list[TopicPaper]:
        """Read the papers that match a topic best. Only those with an English abstract."""
        reply = self._ask_about(
            topic,
            {
                "sort": "relevance_score:desc",
                "per-page": MOST_AT_ONCE,
                "select": "id,title,publication_year,abstract_inverted_index,keywords,"
                "cited_by_count",
            },
            ["has_abstract:true", "language:en"],
        )
        return [
            TopicPaper(
                openalex_id=work["id"].rsplit("/", 1)[-1],
                title=plain_text(work.get("title")) or "Untitled",
                year=work["publication_year"],
                abstract=_read_abstract(work.get("abstract_inverted_index")) or "",
                keywords=[one["display_name"] for one in work.get("keywords") or []],
                cited_by_count=work.get("cited_by_count") or 0,
            )
            for work in reply["results"]
        ]

    def _ask_about(self, topic: Topic, params: dict[str, Any], also: Iterable[str] = ()) -> Any:
        filters = [f"type:!{one}" for one in NOT_PAPERS]
        filters += ["is_retracted:false", f"publication_year:{topic.year_from}-{topic.year_to}"]
        if topic.words:
            # In capital letters, words such as OR are commands to OpenAlex.
            filters.append(f"title_and_abstract.search:{_words_only(topic.words).lower()}")
        if topic.field:
            filters.append(f"topics.field.id:{topic.field}")
        params = {"filter": ",".join([*filters, *also]), **params}
        reply = self._ask_patiently("/works", params)
        if reply is None:
            raise SourceError("OpenAlex could not run this search. Try simpler words.")
        return reply

    def _ask_patiently(self, path: str, params: dict[str, Any], tries: int = 3) -> Any:
        """Ask again after a hiccup, so that a report with many questions does not end there."""
        for _ in range(tries - 1):
            try:
                return self._get(path, params)
            except (KeyRefused, LimitReached) as error:
                if not isinstance(error, Busy):
                    raise
            except SourceError:
                pass
            time.sleep(self.wait)
        return self._get(path, params)

    def check_key(self, key: str) -> None:
        """Raise KeyRefused if OpenAlex does not accept this key."""
        self._get("/works/W2741809807", {"select": "id"}, key=key)

    def _get(self, path: str, params: dict[str, Any], key: str | None = None) -> Any:
        """Ask OpenAlex. Returns None when it says that there is no such thing."""
        key = key or self._read_key()
        # The key goes in a header, because addresses often end up in logs.
        headers = {"Authorization": f"Bearer {key}"} if key else {}
        try:
            response = self._client.get(path, params=params, headers=headers)
            if response.status_code in {400, 404}:
                return None
            if response.status_code in {401, 403}:
                raise KeyRefused("OpenAlex did not accept the key. Check it and save it again.")
            if response.status_code == 429:
                raise _refusal(response, has_key=key is not None)
            response.raise_for_status()
            return response.json()
        except (httpx2.TimeoutException, httpx2.NetworkError) as error:
            raise SourceError(
                "Episteme could not reach OpenAlex. Check your internet connection and try again."
            ) from error
        except (httpx2.HTTPError, ValueError) as error:
            raise SourceError("OpenAlex has a problem right now. Try again in a minute.") from error


def standard_words(text: str) -> str:
    """Write a search in small letters, except AND, OR and NOT, which are commands in OpenAlex.

    In a title that is all in capitals, those three are ordinary words too.
    """
    if text.isupper():
        return text.lower()
    commands = {"AND", "OR", "NOT"}
    return " ".join(word if word in commands else word.lower() for word in text.split())


def _check_for_words(text: str) -> None:
    if not any(sign.isalnum() for sign in text):
        raise SourceError("There are no words in this search. Type a topic.")


def read_work(work: dict[str, Any]) -> PaperRecord:
    """Turn OpenAlex's description of a paper into ours."""
    main_place = work.get("primary_location") or {}
    # The best free place may have only a web page, while another free place has the PDF.
    places = [work.get("best_oa_location"), *(work.get("locations") or [])]
    free = [one for one in places if one and one.get("is_oa")]
    doi = work.get("doi")
    return PaperRecord(
        openalex_id=work["id"].rsplit("/", 1)[-1],
        doi=clean_doi(doi.removeprefix("https://doi.org/")) if doi else None,
        title=plain_text(work.get("title")) or "Untitled",
        authors=[
            person["author"]["display_name"]
            for person in work.get("authorships") or []
            if (person.get("author") or {}).get("display_name")
        ],
        year=work.get("publication_year"),
        venue=(main_place.get("source") or {}).get("display_name")
        or main_place.get("raw_source_name"),
        abstract=_read_abstract(work.get("abstract_inverted_index")),
        url=_web_link(main_place.get("landing_page_url")) or _web_link(doi),
        pdf_url=_first_link(one.get("pdf_url") for one in free),
        free_url=_first_link(one.get("landing_page_url") for one in free),
        cited_by_count=work.get("cited_by_count"),
        is_retracted=bool(work.get("is_retracted")),
        field_ids=_read_fields(work.get("topics")),
        publication=_read_publication(work),
        indexed_in=work.get("indexed_in") or [],
    )


def _read_publication(work: dict[str, Any]) -> dict[str, str]:
    biblio = work.get("biblio") or {}
    details = {
        "type": work.get("type"),
        **{name: biblio.get(name) for name in ("volume", "issue", "first_page", "last_page")},
    }
    return {name: str(value) for name, value in details.items() if value}


def _read_fields(topics: list[dict[str, Any]] | None) -> list[int]:
    """OpenAlex gives a paper up to three topics, the best one first. Each belongs to a field."""
    links = [str((topic.get("field") or {}).get("id") or "") for topic in topics or []]
    numbers = [link.rsplit("/", 1)[-1] for link in links]
    return list(dict.fromkeys(int(number) for number in numbers if number.isdecimal()))


def _read_abstract(index: dict[str, list[int]] | None) -> str | None:
    """OpenAlex stores each word with its positions. Put the words back in order."""
    if not index:
        return None
    placed = sorted((place, word) for word, places in index.items() for place in places)
    return plain_text(" ".join(word for _, word in placed))


def plain_text(text: str | None) -> str | None:
    """Remove formatting such as <i> and turn &amp; back into &."""
    if not text:
        return None
    without_tags = re.sub(r"</?[a-zA-Z][^<>]*>", "", html.unescape(text))
    return " ".join(without_tags.split()) or None


def _web_link(link: str | None) -> str | None:
    """Keep only normal web addresses, so a page never gets a link that runs code."""
    return link if link and re.match(r"https?://", link, re.IGNORECASE) else None


def _first_link(links: Iterable[str | None]) -> str | None:
    return next(filter(None, map(_web_link, links)), None)


def _words_only(text: str) -> str:
    """Remove signs such as commas, which have a special meaning in an OpenAlex filter.

    They are all in ASCII, the basic English signs. Others, such as Hindi vowels, belong to words.
    """
    return " ".join(re.sub(r"(?=[\x00-\x7f])[^\w\s.'-]", " ", text).split())


def _any_of(names: tuple[str, ...]) -> str:
    return " OR ".join(f'"{_words_only(name)}"' for name in names)


def _refusal(response: httpx2.Response, has_key: bool) -> SourceError:
    """Explain "too many requests", which has two causes: a used-up allowance or a busy website."""
    text = response.text.lower()
    # OpenAlex has several names for the allowance. askOpenAlex.ts has the same rule.
    if ("budget" in text or "credits" in text) and "temporarily" not in text:
        if has_key:
            return LimitReached(
                "Today's free OpenAlex allowance is used up. It starts again at midnight UTC."
            )
        return SearchesOver(
            "You have used today's free searches. Add a free key to keep searching."
        )
    if has_key:
        return SourceError("OpenAlex is busy right now. Try again in a minute.")
    return Busy(
        "OpenAlex is busy, so it is limiting searches without a key. "
        "Try again in a minute, or add a free key."
    )
