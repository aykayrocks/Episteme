"""Reading many abstracts at once: which methods, datasets, themes and places do they mention?

No AI service is needed. OpenAlex gives keywords to every paper, and we use those of the whole
sample as a word list. But a keyword alone proves nothing, so we count a paper only if its own title
or abstract has the words. Every count therefore has a sentence behind it.
"""

import re
import unicodedata
from collections import Counter, defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from functools import lru_cache

from episteme import trends_words
from episteme.openalex import TopicPaper
from episteme.sentences import split_text

FEWEST_PAPERS = 3  # A keyword that OpenAlex gives to fewer papers is not looked for.
SMALL_WORDS = frozenset(trends_words.SMALL_WORDS.split())
# "obstructive sleep apnea (OSA)" tells us that OSA is the same thing.
SHORT_NAME = re.compile(r"((?:[\w'’]+[ -]){1,7}[\w'’]+)\s*\(([A-Z][A-Za-z0-9-]{1,8})\)")
# The names just before words such as "dataset". They have a capital letter or a digit.
DATASET = re.compile(
    r"((?:[A-Z][\w/+-]*|\d[\w-]*[A-Z][\w-]*)(?:[ ](?:[A-Z0-9][\w/+-]*|of|and|for)){0,6})"
    r" (?i:data ?sets?|database|corpus|corpora|benchmark|biobank|data repository)\b"
)
# Words that begin a sentence or a title, and are not part of the name of a dataset.
NOT_A_NAME = frozenset(trends_words.NOT_A_NAME.split())


@dataclass(frozen=True)
class Thing:
    """Something to look for, such as a method. Any of its phrases counts."""

    name: str
    aliases: tuple[str, ...]  # As people write them, for a search in OpenAlex.
    phrases: tuple[str, ...]  # Simplified by `simplify`, with a space on both sides.
    # Names whose capital letters matter: MIMIC is a dataset, but "mimic" is a verb.
    capitals: re.Pattern[str] | None = None

    def is_in(self, text: str, simple: str) -> bool:
        """Look in a text, given as it is and simplified."""
        if any(phrase in simple for phrase in self.phrases):
            return True
        # Looking for plain letters first is much faster than a pattern.
        has_letters = self.capitals and any(name in text for name in self.aliases)
        return bool(has_letters and self.capitals and self.capitals.search(text))


@dataclass(frozen=True)
class Country:
    name: str
    continent: str


@dataclass
class Found[Kind: (Thing, Country)]:
    """A thing or a country, and the papers whose title or abstract mentions it.

    A paper is a number: its place in the sample.
    """

    thing: Kind
    papers: set[int] = field(default_factory=set)


class Reader:
    """The sample, prepared so that looking for hundreds of phrases takes a second or two."""

    def __init__(self, papers: list[TopicPaper]) -> None:
        self.papers = papers
        self.sentences: list[list[str]] = [[one.title, *split_text(one.abstract)] for one in papers]
        self._simple = [[simplify(one) for one in sentences] for sentences in self.sentences]
        # The bar keeps a phrase from running over the end of a sentence.
        self._texts = [" | ".join(one) for one in self.sentences]
        self._simple_texts = ["|".join(one) for one in self._simple]

    def look_for(self, things: Iterable[Thing]) -> list[Found[Thing]]:
        """Find every paper for each thing, the most common thing first."""
        found = [Found(thing, self._papers_with(thing)) for thing in things]
        return sorted(
            (one for one in found if one.papers),
            key=lambda one: (-len(one.papers), one.thing.name.casefold()),
        )

    def quote(self, place: int, thing: Thing) -> str:
        """The sentence of this paper that mentions the thing, from the title only if need be."""
        order: list[int] = [*range(1, len(self.sentences[place])), 0]
        for number in order:
            if thing.is_in(self.sentences[place][number], self._simple[place][number]):
                return self.sentences[place][number]
        return ""

    def _papers_with(self, thing: Thing) -> set[int]:
        return {
            place
            for place, (text, simple) in enumerate(
                zip(self._texts, self._simple_texts, strict=True)
            )
            if thing.is_in(text, simple)
        }


def simplify(text: str) -> str:
    """Write words in one way: small letters, no signs, American spelling and no plurals."""
    plain = unicodedata.normalize("NFKD", text).casefold()
    plain = "".join(letter for letter in plain if not unicodedata.combining(letter))
    return f" {' '.join(map(_simplify_word, re.findall(r'\w+', plain)))} "


@lru_cache(maxsize=50_000)
def _simplify_word(word: str) -> str:
    if word.endswith("yses"):  # analyses
        return word[:-2] + "is"
    if len(word) > 4 and word.endswith("ies"):
        word = word[:-3] + "y"
    elif len(word) > 3 and word.endswith("s") and not word.endswith(("ss", "us", "is")):
        word = word[:-1]
    word = re.sub(r"is(e|ed|ing|ation)$", r"iz\1", word) if len(word) > 7 else word
    return word.replace("modell", "model").replace("behaviour", "behavior")


def read_list(text: str) -> list[list[str]]:
    """Read one of the lists in trends_words.py: the names of each thing."""
    return [line.split(" | ") for line in text.strip().splitlines()]


def make_thing(names: list[str], is_dataset: bool = False) -> Thing:
    """Datasets often have an ordinary word as their name, so there every single word counts."""
    pattern = r"[\w-]+" if is_dataset else r"(?=.*[A-Z].*[A-Z])[A-Z0-9-]+"
    in_capitals = [name for name in names if re.fullmatch(pattern, name)]
    others = [name for name in names if name not in in_capitals]
    either = "|".join(map(re.escape, in_capitals))
    return Thing(
        name=names[0],
        aliases=tuple(names),
        phrases=tuple(dict.fromkeys(map(simplify, others))),
        capitals=re.compile(rf"(?<!\w)(?:{either})s?(?!\w)") if in_capitals else None,
    )


def _read_words(text: str) -> frozenset[str]:
    return frozenset(simplify(one) for one in text.split(";"))


METHOD_ENDINGS = tuple(_read_words(trends_words.METHOD_ENDINGS))
NOT_METHODS = _read_words(trends_words.NOT_METHODS)
LIBRARIES = _read_words(trends_words.LIBRARIES)
NOT_THEMES = _read_words(trends_words.NOT_THEMES)


def find_names(reader: Reader, topic: str) -> tuple[list[Thing], list[Thing], list[Thing]]:
    """Choose what to look for in these papers: methods, datasets and themes."""
    keywords = _common_keywords(reader)
    short_names = _find_short_names(reader)
    listed = [make_thing(names) for names in read_list(trends_words.METHODS)]
    methods = [one for one in listed if not any(_is_topic(name, topic) for name in one.aliases)]
    datasets = [make_thing(names, is_dataset=True) for names in read_list(trends_words.DATASETS)]
    known = {simplify(name) for one in (*listed, *datasets) for name in one.aliases}
    not_datasets = known | LIBRARIES | {simplify(one) for one in (*keywords, *short_names.values())}
    datasets += _find_datasets(reader, not_datasets)
    known |= {simplify(name) for one in datasets for name in one.aliases}
    # A single word, such as "questionnaire", does not make a longer name the same thing.
    telling = {
        phrase for one in (*listed, *datasets) for phrase in one.phrases if " " in phrase[1:-1]
    }
    telling |= {simplify(name) for one in listed if one.capitals for name in one.aliases[:2]}
    places = PlaceFinder()
    themes: list[Thing] = []
    for name in keywords:
        phrase = simplify(name)
        if _is_topic(name, topic) or phrase in NOT_THEMES or places.find(name):
            continue
        # "Regression" says less than a method we have, and "random forest regression" is already
        # counted as "random forest".
        if len(phrase) < 6 or any(phrase in one for one in known):
            continue
        if any(one in phrase for one in telling):
            continue
        names = [name]
        if (short := short_names.get(phrase)) and simplify(short) not in known:
            names.append(short)
        is_method = phrase.endswith(METHOD_ENDINGS) and phrase not in NOT_METHODS
        # "Task" alone is not a method, but "n-back task" is.
        (methods if is_method and len(phrase.split()) > 1 else themes).append(make_thing(names))
    return methods, datasets, themes


def _is_topic(name: str, topic: str) -> bool:
    """Every paper is about the topic, so counting it says nothing."""
    starts = tuple(word[:6] for word in simplify(topic).split() if word not in SMALL_WORDS)
    words = [word for word in simplify(name).split() if word not in SMALL_WORDS]
    return all(word.startswith(starts) for word in words)


def _common_keywords(reader: Reader) -> list[str]:
    """The keywords of the sample, the most common first. Plurals count with their singular."""
    counts: Counter[str] = Counter()
    spellings: dict[str, Counter[str]] = defaultdict(Counter)
    for paper in reader.papers:
        for phrase, keyword in {simplify(one): one for one in paper.keywords}.items():
            counts[phrase] += 1
            spellings[phrase][keyword] += 1
    return [
        spellings[phrase].most_common(1)[0][0]
        for phrase, count in counts.most_common()
        if count >= FEWEST_PAPERS
    ]


def _find_short_names(reader: Reader) -> dict[str, str]:
    """Learn short names from the papers, such as OSA. Two papers must explain it the same way."""
    seen: Counter[tuple[str, str]] = Counter()
    for sentences in reader.sentences:
        pairs = set()
        for sentence in (one for one in sentences if "(" in one):
            for before, short in SHORT_NAME.findall(sentence):
                words = re.split(r"[ -]", before)
                for size in range(2, len(words) + 1):
                    initials = "".join(word[0] for word in words[-size:] if word).casefold()
                    if initials == short.rstrip("s").casefold():
                        pairs.add((simplify(" ".join(words[-size:])), short.rstrip("s")))
        seen.update(pairs)
    return {
        phrase: short
        for (phrase, short), count in reversed(seen.most_common())
        if count >= 2 and len(short) >= 3
    }


def _find_datasets(reader: Reader, known: set[str]) -> list[Thing]:
    """Find names in front of words such as "dataset" and "corpus", in at least two papers."""
    names: Counter[str] = Counter()
    for sentences in reader.sentences:
        in_paper = set()
        for sentence in sentences[1:]:
            for match in DATASET.finditer(sentence):
                words = match[1].split()
                while words and words[0].casefold() in NOT_A_NAME:
                    words.pop(0)
                while words and words[-1].casefold() in NOT_A_NAME:
                    words.pop()
                name = " ".join(words)
                if len(name) >= 3 and re.search(r"[A-Z].*[A-Z0-9]|\d", name):
                    in_paper.add(name)
        names.update(in_paper)
    return [
        make_thing([name], is_dataset=True)
        for name, count in names.most_common()
        if count >= 2 and simplify(name) not in known
    ]


class PlaceFinder:
    """Finds the countries that a text names. Capital letters matter here: Chile, not chile."""

    def __init__(self) -> None:
        self._countries: dict[str, Country] = {}
        for line in trends_words.PLACES.strip().splitlines():
            continent, countries = line.split(": ", 1)
            for names in countries.split("; "):
                first, *others = names.split(" | ")
                country = Country(first, continent)
                self._countries |= {name: country for name in (first, *others)}
        # The longest name goes first, so that "South Korean" is not read as something else.
        longest_first = sorted(self._countries, key=len, reverse=True)
        either = "|".join(map(re.escape, longest_first))
        self._pattern = re.compile(rf"(?<!\w)(?=[A-Z])(?:{either})(?![\w$])")

    def names_in(self, continent: str) -> tuple[str, ...]:
        """Names to search for in OpenAlex, which cannot tell "US" from "us"."""
        names = [name for name, one in self._countries.items() if one.continent == continent]
        return (continent, *(name for name in names if len(name) > 3 and name != "U.S."))

    def find(self, text: str) -> list[Country]:
        return [self._countries[name] for name in self._pattern.findall(text)]

    def look_in(self, reader: Reader) -> tuple[list[Found[Country]], dict[tuple[int, str], str]]:
        """Return the countries, and the sentence that names each one in each paper."""
        found: dict[str, Found[Country]] = {}
        quotes: dict[tuple[int, str], str] = {}
        for place, sentences in enumerate(reader.sentences):
            # The abstract goes before the title.
            for sentence in (*sentences[1:], sentences[0]):
                for country in self.find(sentence):
                    found.setdefault(country.name, Found(country)).papers.add(place)
                    quotes.setdefault((place, country.name), sentence)
        order = sorted(found.values(), key=lambda one: (-len(one.papers), one.thing.name))
        return order, quotes
