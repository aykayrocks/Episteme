"""Check that nothing the AI invents gets past us."""

import pytest

from episteme.answers import Answer, Draft, QuoteFinder
from episteme.finder import MOST_WORDS, find_sentences
from episteme.sentences import Sentence

PAPER = [
    Sentence("We asked 40 students about their sleep.", 2, "methods"),
    Sentence("Sleep did not improve the memory of older students (p = 0.21).", 3, "results"),
    Sentence("Our sample was small.", 5, "discussion"),
]


def check(answer: str, *quotes: str) -> Answer:
    return QuoteFinder(PAPER).check(Draft(answer=answer, quotes=list(quotes)))


def test_shows_the_whole_sentence_with_its_page() -> None:
    # The quote alone would say the opposite of the paper.
    answer = check("Memory did not improve.", "improve the memory of older students")

    assert answer.state == "found"
    [quote] = answer.quotes
    assert quote.text == "Sleep did not improve the memory of older students (p = 0.21)."
    assert (quote.page, quote.section) == (3, "results")


def test_spaces_and_signs_do_not_matter() -> None:
    assert check("40 students.", "we asked 40  stu-dents about their sleep").state == "found"


def test_an_invented_quote_is_refused() -> None:
    answer = check("It helps memory.", "Sleep improved the memory of older students")

    assert answer == Answer(state="unconfirmed")


def test_a_very_short_quote_proves_nothing() -> None:
    assert check("It was small.", "small").state == "unconfirmed"


def test_an_invented_number_is_refused() -> None:
    assert check("They asked 400 students.", PAPER[0].text).state == "unconfirmed"


def test_an_empty_answer_means_not_stated() -> None:
    assert check("").state == "not_stated"


def test_a_quote_can_cover_two_sentences() -> None:
    answer = check("Memory.", "older students (p = 0.21). Our sample was small.")

    assert answer.quotes[0].text == f"{PAPER[1].text} {PAPER[2].text}"


def test_a_normal_paper_is_read_completely() -> None:
    assert find_sentences(PAPER) == PAPER


def test_a_very_long_text_is_cut_down_to_the_telling_sentences() -> None:
    dull = Sentence("The old house stood near the river " * 100, 1, "other")
    telling = Sentence("A limitation of this study is that our sample was small.", 90, "discussion")

    chosen = find_sentences([dull] * 50 + [telling] + [dull] * 50)

    assert telling in chosen
    assert sum(len(one.text.split()) for one in chosen) <= MOST_WORDS


@pytest.mark.parametrize(
    ("paper", "answer"),
    [
        ("We asked 1,234 students about it.", "They asked 1234 students."),
        ("We asked 1234 students about it.", "They asked 1,234 students."),
        ("We asked three groups of students.", "They asked 3 groups."),
    ],
)
def test_a_number_can_be_written_in_another_way(paper: str, answer: str) -> None:
    finder = QuoteFinder([Sentence(paper, 1, "methods")])

    assert finder.check(Draft(answer=answer, quotes=[paper])).state == "found"
