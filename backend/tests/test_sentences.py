"""Check that a paper is cut into whole sentences."""

import pytest

from episteme.paper_text import Paragraph
from episteme.sections import BACK
from episteme.sentences import split_paper, split_text


@pytest.mark.parametrize(
    "sentences",
    [
        ["We studied forty adult students here.", "They all slept for eight hours."],
        ["Smith et al. (2020) found the same thing.", "We agree with their main result."],
        ["This was seen in many cities.12,13", "Others did not see it at all."],
        ["The wave has a frequency of 1.8 GHz in water.", "It is quite easy to measure."],
        ["We sampled the tree A. sibirica in five places.", "All five trees were ill."],
        ["Did the students sleep well at night?", "“Yes” was the answer of nearly all."],
    ],
)
def test_splits_text(sentences: list[str]) -> None:
    assert split_text(" ".join(sentences)) == sentences


def test_leaves_out_tables() -> None:
    assert split_text("Site A 12 (55%) 14 (52%) 2 (33%) 33 (52%) n = 4") == []


def test_joins_a_sentence_over_two_pages_even_with_a_figure_between() -> None:
    paragraphs = [
        Paragraph(1, "We found that students who sleep well also", "results"),
        Paragraph(1, "Figure 2. The hours of sleep of each student.", "results"),
        Paragraph(2, "remember more words the next day.", "results"),
    ]

    first, _ = split_paper(paragraphs)

    assert first.text == (
        "We found that students who sleep well also remember more words the next day."
    )
    assert first.page == 1


def test_knows_the_page_of_each_sentence_in_a_paragraph_over_two_pages() -> None:
    paragraphs = [
        Paragraph(1, "Many cities have dirty air today. The predictive power of models has been"),
        Paragraph(2, "reported to be high in most. This paper proposes a new model for cities."),
    ]

    assert [(one.text.split()[0], one.page) for one in split_paper(paragraphs)] == [
        ("Many", 1),
        ("The", 1),
        ("This", 2),
    ]


def test_leaves_out_headings_and_references() -> None:
    paragraphs = [
        Paragraph(1, "A long heading with quite some words", "methods", is_heading=True),
        Paragraph(1, "We asked forty students about their sleep.", "methods"),
        Paragraph(2, "Smith wrote a book about sleep and memory.", BACK),
    ]

    assert [one.text for one in split_paper(paragraphs)] == [
        "We asked forty students about their sleep."
    ]
