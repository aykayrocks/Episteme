"""Check that headings are recognised, and that ordinary lines are left alone."""

import pytest

from episteme.paper_text import clean
from episteme.sections import BACK, OTHER, heading_kind


@pytest.mark.parametrize(
    ("line", "kind"),
    [
        ("Abstract", "abstract"),
        ("1. INTRODUCTION", "introduction"),
        ("2 Materials and methods", "methods"),
        ("RESULTS AND DISCUSSION", "results"),
        ("IV. Discussion", "discussion"),
        ("Strengths and limitations of this study", "limitations"),
        ("5. Conclusions", "conclusion"),
        ("References", BACK),
        ("Conflict of interest", BACK),
        ("3. The empirical wavelet transform", OTHER),
        ("2.1 Participants", ""),  # A subheading stays in the section it is in.
        ("results suggest that sleep helps", None),
        ("Results suggest that sleep helps", None),
        ("The samples were frozen.", None),
    ],
)
def test_recognises_headings(line: str, kind: str | None) -> None:
    assert heading_kind(line, before="The end.") == kind


def test_a_number_in_the_middle_of_a_sentence_is_not_a_heading() -> None:
    assert heading_kind("12 Patients were given the medicine", before="In the end, only") is None


def test_each_paragraph_knows_its_section() -> None:
    page = "\n".join(
        [
            "A study of sleep",
            "Methods",
            "We asked forty students to keep a diary of their sleep for one whole month.",
            "References",
            "1. Smith J. Sleep and memory. Journal of Sleep, 2020.",
        ]
    )

    found = [(one.section, one.is_heading) for one in clean([page])]

    assert found == [
        ("front", False),
        ("methods", True),
        ("methods", False),
        (BACK, True),
        (BACK, False),
    ]
