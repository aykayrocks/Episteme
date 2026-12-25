"""Collect the sentences that the sentence sorter learns from.

    uv run python training/build_data.py

It reads papers_used.csv, downloads those papers from PubMed Central and CSAbstruct from GitHub,
labels the sentences with label_rules.py and writes train.csv, validation.csv, test.csv and
credits.csv. Those files are large, so they stay out of Git: this script makes them again.
"""

import argparse
import csv
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from collections.abc import Iterable, Iterator
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import asdict, dataclass, fields
from itertools import zip_longest
from pathlib import Path

import httpx2
from label_rules import LABELS, Place, guess_label

from episteme.sentences import split_text

HERE = Path(__file__).parent
PMC = "https://pmc-oa-opendata.s3.amazonaws.com"
CSABSTRUCT = (
    "https://raw.githubusercontent.com/allenai/sequential_sentence_classification"
    "/cf5ad6c663550dd8203f148cd703768d9ee86ff4/data/CSAbstruct"
)
# CSAbstruct has "method", but does not say whether it means the data, the technique or the steps.
# It stays "methodology", the widest of the three.
CSABSTRUCT_LABELS = {
    "background": "other",
    "objective": "objective",
    "method": "methodology",
    "result": "findings",
    "other": "other",
}
FREE_LICENCES = {"CC BY", "CC0"}
SPLITS = ("train", "validation", "test")

MOST_PER_LABEL = 3000
# On top of those. Few, because all of them come from computer science.
MOST_BY_PEOPLE = 500
# So that a label is not learned mostly from the one field that has many examples of it.
MOST_PER_FIELD = 250
# Nearly every paper has a "Statistical analysis" section. Without a limit, "techniques" would
# mean statistics and hardly any algorithm or instrument.
MOST_STATISTICS = 1200
MOST_PER_PAPER = 2  # Of one label, so that no single paper shapes what a label looks like.
FEWEST_WORDS, MOST_WORDS = 6, 80
# Parts of the XML that are not running text.
SKIP = {
    "caption", "def-list", "disp-formula", "disp-quote", "fig", "fig-group", "fn", "graphic",
    "inline-formula", "label", "list", "math", "media", "supplementary-material", "table",
    "table-wrap", "table-wrap-group", "tex-math", "title",
}  # fmt: skip
HOLE = "\N{REPLACEMENT CHARACTER}"  # Marks a formula we left out.


@dataclass(frozen=True)
class Example:
    text: str
    label: str
    field: str
    # "heading" and "wording" come from our rules, "human" from people. See label_rules.Guess.
    source: str
    # For checking only. A model must never see it: the heading gives the answer away.
    heading: str
    paper_id: str
    split: str


@dataclass(frozen=True)
class Credit:
    """What the CC BY licence asks us to say about each paper."""

    paper_id: str
    title: str
    citation: str
    licence: str


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawTextHelpFormatter
    )
    parser.add_argument("--papers", type=Path, default=HERE / "papers_used.csv")
    parser.add_argument("--out", type=Path, default=HERE / "data")
    parser.add_argument("--downloads", type=Path, default=HERE / "downloads")
    options = parser.parse_args()

    with options.papers.open(encoding="utf-8", newline="") as file:
        field_of = {row["paper_id"]: row["field"] for row in csv.DictReader(file)}
    print(f"Downloading {len(field_of)} papers. The first time takes a while.")
    credits = download_papers(field_of, options.downloads)
    # Reading is slow, so every processor core takes a share.
    with ProcessPoolExecutor() as pool:
        paths = [options.downloads / f"{paper_id}.xml" for paper_id in credits]
        papers = pool.map(read_paper, paths, [field_of[key] for key in credits], chunksize=50)
        found = [example for paper in papers for example in paper]
    found += read_csabstruct(options.downloads)
    chosen = choose(remove_repeats(found))
    check(chosen)

    options.out.mkdir(parents=True, exist_ok=True)
    for split in SPLITS:
        write_csv(options.out / f"{split}.csv", [one for one in chosen if one.split == split])
    used = {one.paper_id for one in chosen}
    write_csv(options.out / "credits.csv", [one for key, one in credits.items() if key in used])
    print_report(chosen)


def download_papers(paper_ids: Iterable[str], folder: Path) -> dict[str, Credit]:
    """Download the papers that are really free to reuse, and return whom to credit."""
    folder.mkdir(parents=True, exist_ok=True)
    with (
        httpx2.Client(timeout=60, transport=httpx2.HTTPTransport(retries=3)) as client,
        ThreadPoolExecutor(16) as pool,
    ):
        found = pool.map(lambda paper_id: _download_paper(client, paper_id, folder), paper_ids)
        return {credit.paper_id: credit for credit in found if credit}


def _download_paper(client: httpx2.Client, paper_id: str, folder: Path) -> Credit | None:
    about = folder / f"{paper_id}.json"
    if not _save(client, f"{PMC}/metadata/{paper_id}.1.json", about):
        return None
    facts = json.loads(about.read_bytes())
    # OpenAlex already said CC BY, but PubMed Central is the one that hands out the text.
    if facts["license_code"] not in FREE_LICENCES or facts["is_retracted"]:
        return None
    if not _save(client, f"{PMC}/{paper_id}.1/{paper_id}.1.xml", folder / f"{paper_id}.xml"):
        return None
    return Credit(paper_id, facts["title"], facts["citation"], facts["license_code"])


def _save(client: httpx2.Client, url: str, path: Path) -> bool:
    if path.exists():
        return True
    reply = client.get(url)
    if reply.status_code in (403, 404):  # The bucket answers 403 for a file that is gone.
        return False
    reply.raise_for_status()
    # Write under another name first, so that a broken download never looks finished.
    unfinished = path.with_suffix(".part")
    unfinished.write_bytes(reply.content)
    unfinished.replace(path)
    return True


def read_paper(path: Path, field: str) -> list[Example]:
    return list(find_examples(path.read_bytes(), path.stem, field))


def find_examples(xml: bytes, paper_id: str, field: str) -> Iterator[Example]:
    split = split_of(paper_id)
    for place, sentences in _read_sections(ET.fromstring(xml)):
        for text in sentences:
            guess = guess_label(text, place, is_alone=len(sentences) == 1)
            if guess and is_clean(text):
                heading = " > ".join(place.headings)
                yield Example(text, guess.label, field, guess.source, heading, paper_id, split)


def split_of(paper_id: str) -> str:
    """Give every paper one fixed place, so no paper is in both training and test."""
    return {0: "test", 1: "validation"}.get(_digest(paper_id) % 10, "train")


def _digest(text: str) -> int:
    return int(hashlib.sha256(text.encode()).hexdigest(), 16)


def _read_sections(root: ET.Element) -> Iterator[tuple[Place, list[str]]]:
    for abstract in root.iterfind("./front//abstract"):
        # Other types are summaries in pictures, or for the general public.
        if abstract.get("abstract-type") in (None, "structured"):
            yield from _walk(abstract, (), is_abstract=True)
    body = root.find("body")
    if body is not None:
        yield from _walk(body, (), is_abstract=False)


def _walk(
    section: ET.Element, headings: tuple[str, ...], is_abstract: bool
) -> Iterator[tuple[Place, list[str]]]:
    sentences = [
        text for paragraph in _paragraphs(section) for text in split_text(_read_text(paragraph))
    ]
    if sentences:
        yield Place(is_abstract, headings), sentences
    for inner in section.iterfind("sec"):
        title = inner.find("title")
        name = _read_text(title) if title is not None else ""
        yield from _walk(inner, (*headings, name), is_abstract)


def _paragraphs(parent: ET.Element) -> Iterator[ET.Element]:
    for child in parent:
        if child.tag == "p":
            yield child
        if child.tag in ("p", "list", "list-item"):
            yield from _paragraphs(child)


def _read_text(element: ET.Element) -> str:
    return " ".join("".join(_pieces(element)).split())


def _pieces(element: ET.Element) -> Iterator[str]:
    yield element.text or ""
    for child in element:
        if child.tag in ("inline-formula", "disp-formula"):
            yield f" {HOLE} "
        elif child.tag not in SKIP:
            yield from _pieces(child)
        yield child.tail or ""


def is_clean(text: str) -> bool:
    return (
        FEWEST_WORDS <= len(text.split()) <= MOST_WORDS
        and HOLE not in text
        and (text[0].isupper() or text[0].isdigit() or text[0] in '“"(')
        and re.search(r"[.?!][\])”\"’']*(?:\d[\d, –-]*)?$", text) is not None
    )


def read_csabstruct(folder: Path) -> Iterator[Example]:
    """Read abstracts about computer science, labelled by people. Licence: Apache 2.0."""
    files = {"train": "train", "dev": "validation", "test": "test"}
    with httpx2.Client(timeout=60) as client:
        for name, split in files.items():
            path = folder / f"csabstruct-{name}.jsonl"
            if not _save(client, f"{CSABSTRUCT}/{name}.jsonl", path):
                raise SystemExit("CSAbstruct is no longer at its address on GitHub.")
            for number, line in enumerate(path.read_text(encoding="utf-8").splitlines()):
                abstract = json.loads(line)
                paper_id = f"CSAbstruct-{name}-{number}"
                for text, label in zip(abstract["sentences"], abstract["labels"], strict=True):
                    if is_clean(text):
                        yield Example(
                            text, CSABSTRUCT_LABELS[label], "Computer Science", "human", "",
                            paper_id, split,
                        )  # fmt: skip


def remove_repeats(examples: Iterable[Example]) -> list[Example]:
    """Keep a sentence once. One that differs only in its numbers counts as the same.

    If the same sentence has two labels, we cannot tell which is right, so it goes.
    """
    groups: dict[str, list[Example]] = defaultdict(list)
    for example in examples:
        groups[fingerprint(example.text)].append(example)
    return [group[0] for group in groups.values() if len({one.label for one in group}) == 1]


def fingerprint(text: str) -> str:
    return " ".join(re.findall(r"[^\W\d_]+", text.lower()))


def choose(examples: list[Example]) -> list[Example]:
    """Take a limited number of each label, with every field getting an equal turn."""
    # As good as random, but the same every time, even if some papers are gone by then.
    examples = sorted(examples, key=lambda one: _digest(one.paper_id + one.text))
    chosen = []
    for label in LABELS:
        per_paper: Counter[str] = Counter()
        by_people = []
        queues: dict[str, list[Example]] = defaultdict(list)
        for one in examples:
            if one.label != label or per_paper[one.paper_id] == MOST_PER_PAPER:
                continue
            per_paper[one.paper_id] += 1
            if one.source == "human":
                by_people.append(one)
            else:
                queues[one.field].append(one)
        chosen += by_people[:MOST_BY_PEOPLE]
        statistics = {key: [one for one in q if _is_statistics(one)] for key, q in queues.items()}
        rest = {key: [one for one in q if not _is_statistics(one)] for key, q in queues.items()}
        some = _take_turns(statistics, MOST_STATISTICS)
        chosen += some + _take_turns(rest, MOST_PER_LABEL - len(some))
    return chosen


def _is_statistics(example: Example) -> bool:
    return example.label == "techniques" and "statistic" in example.heading.lower()


def _take_turns(queues: dict[str, list[Example]], most: int) -> list[Example]:
    rounds = zip_longest(*(queues[field][:MOST_PER_FIELD] for field in sorted(queues)))
    return [one for one_round in rounds for one in one_round if one][:most]


def check(examples: list[Example]) -> None:
    """Stop if the data could give a model a better score than it deserves."""
    splits_of: dict[str, set[str]] = defaultdict(set)
    for one in examples:
        splits_of[one.paper_id].add(one.split)
    if any(len(splits) > 1 for splits in splits_of.values()):
        raise SystemExit("A paper is in more than one of training, validation and test.")
    if len({fingerprint(one.text) for one in examples}) < len(examples):
        raise SystemExit("A sentence is in the data twice.")


def write_csv(path: Path, rows: list[Example] | list[Credit]) -> None:
    # utf-8-sig, because Excel reads plain UTF-8 wrongly.
    with path.open("w", encoding="utf-8-sig", newline="") as file:
        writer = csv.DictWriter(file, [one.name for one in fields(rows[0])])
        writer.writeheader()
        writer.writerows(asdict(row) for row in rows)


def print_report(examples: list[Example]) -> None:
    by_split = Counter((one.label, one.split) for one in examples)
    by_source = Counter((one.label, one.source) for one in examples)
    names = (*SPLITS, "heading", "wording", "human")
    print(f"\n{'label':<18}" + "".join(f"{name:>12}" for name in names) + f"{'fields':>12}")
    for label in LABELS:
        counts = [by_split[label, name] + by_source[label, name] for name in names]
        fields_seen = len({one.field for one in examples if one.label == label})
        print(f"{label:<18}" + "".join(f"{one:>12}" for one in [*counts, fields_seen]))
    papers = len({one.paper_id for one in examples})
    print(f"\n{len(examples)} sentences from {papers} papers.")


if __name__ == "__main__":
    main()
