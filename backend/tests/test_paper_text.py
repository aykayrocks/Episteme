"""Check that the cleaner repairs what PDFs break, and leaves the rest alone."""

import pytest
from fastapi.testclient import TestClient
from test_uploads import make_pdf, send

from episteme.paper_text import Paragraph, clean


def clean_page(*lines: str) -> list[str]:
    return [paragraph.text for paragraph in clean(["\n".join(lines)])]


@pytest.mark.parametrize(
    ("first", "second", "elsewhere", "expected"),
    [
        ("the ob-", "jective is", "", "the objective is"),
        ("we pre-", "train it", "Another pre-train step", "we pre-train it"),
        ("a left-to-", "right model", "", "a left-to-right model"),
        ("a second-", "generation tool", "The second new generation", "a second-generation tool"),
        ("during 2010-", "2015 only", "", "during 2010-2015 only"),
        ("see github.com/", "episteme now", "", "see github.com/episteme now"),
    ],
)
def test_joins_words_cut_at_the_end_of_a_line(
    first: str, second: str, elsewhere: str, expected: str
) -> None:
    assert clean_page(first, second, elsewhere)[0].startswith(expected)


def test_repairs_letters_and_spaces() -> None:
    assert clean_page("signiﬁcant  \ue104ow of T- cells, pre- and post-test") == [
        "significant flow of T-cells, pre- and post-test"
    ]


def test_rebuilds_paragraphs() -> None:
    assert clean_page(
        "Results",
        "This is a full line of the first paragraph and",
        "it goes on until it ends here.",
        "The second paragraph starts on a new line that",
        "is also as long as the others are, nearly so.",
        "• A point in a list",
        "Fig. 2 What the picture shows",
    ) == [
        "Results",
        "This is a full line of the first paragraph and it goes on until it ends here.",
        "The second paragraph starts on a new line that "
        "is also as long as the others are, nearly so.",
        "• A point in a list",
        "Fig. 2 What the picture shows",
    ]


def test_removes_headers_and_keeps_page_numbers() -> None:
    # The first and last lines of a real page say something different on every page.
    bodies = [[f"{word} line {letter}" for letter in "abcdefgh"] for word in ("one", "two", "six")]
    pages = [
        "\n".join([f"Smith et al. {number}", *body, str(number)])
        for number, body in enumerate(bodies, start=1)
    ]

    paragraphs = clean(pages)

    assert [paragraph.page for paragraph in paragraphs] == [1, 2, 3]
    assert paragraphs[1] == Paragraph(2, " ".join(bodies[1]))


def test_gives_the_text_of_an_uploaded_pdf(client: TestClient) -> None:
    paper = send(client, make_pdf("The ob-", "jective is clear"), "draft.pdf").json()["paper"]

    reply = client.get(f"/api/uploads/{paper['id']}/text").json()

    assert reply == {
        "title": "draft",
        "page_count": 1,
        "pages": [
            {
                "number": 1,
                "before": "The ob-\njective is clear",
                "paragraphs": ["The objective is clear"],
            }
        ],
    }
    assert client.get("/api/uploads/999/text").status_code == 404
