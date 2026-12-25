import pytest
from build_data import Example, check, choose, find_examples, remove_repeats, split_of
from label_rules import LABELS, Guess, Place, guess_label

PAPER = b"""<article><front><article-meta><abstract>
<sec><title>Objective</title><p>To compare two ways of teaching fractions to children.</p></sec>
<sec><title>Results</title><p>Pupils in the first group scored 12% higher.</p></sec>
</abstract><abstract abstract-type="graphical"><p>Our main result as a picture.</p></abstract>
</article-meta></front><body>
<sec><title>2. Methods</title><sec><title>2.1. Participants</title>
<p>We recruited 120 pupils<xref>4</xref> from six schools. They gave written consent.</p>
<p>The size was <inline-formula><tex-math>n=3</tex-math></inline-formula> pupils in each group.</p>
</sec></sec>
<sec><title>5. Limitations</title><p>Our sample was small and came from one city.</p>
<list><list-item><p>Future studies should include more schools.</p></list-item></list></sec>
</body></article>"""


def make(text: str, label: str = "dataset", paper: str = "PMC1", field: str = "Physics") -> Example:
    return Example(text, label, field, "heading", "", paper, split_of(paper))


def test_reads_the_labels_from_the_headings() -> None:
    found = [(one.label, one.text) for one in find_examples(PAPER, "PMC1", "Social Sciences")]
    assert found == [
        ("objective", "To compare two ways of teaching fractions to children."),
        ("findings", "Pupils in the first group scored 12% higher."),
        ("dataset", "We recruited 120 pupils4 from six schools."),
        ("limitations", "Our sample was small and came from one city."),
        ("future_work", "Future studies should include more schools."),
    ]


@pytest.mark.parametrize(
    ("heading", "text", "expected"),
    [
        ("Introduction", "We hypothesized that sleep helps memory.", "research_question"),
        ("Discussion", "We hypothesized that sleep helps memory.", None),
        ("Hypotheses", "Hypothesis 1 was supported by the data.", None),
        ("Introduction", "The aim of this study was to test a new drug.", "objective"),
        ("Introduction", "Malaria kills many children every year.", "other"),
        ("Strengths and limitations", "A strength is our large sample.", None),
        ("Statistical analysis", "Groups were compared using a t-test.", "techniques"),
        ("Evaluation metrics", "We measured accuracy and recall.", "evaluation"),
        ("Participants", "The mice were housed in 12 cages.", None),
        ("A name of its own", "Anything can stand here, so we cannot tell.", None),
    ],
)
def test_says_nothing_when_in_doubt(heading: str, text: str, expected: str | None) -> None:
    guess = guess_label(text, Place(False, (heading,)))
    assert (guess.label if guess else None) == expected


def test_says_when_the_words_gave_the_label_away() -> None:
    text = "Future research should study older people."
    assert guess_label(text, Place(False, ("Conclusion",))) == Guess("future_work", "wording")


def test_keeps_a_repeated_sentence_once_and_drops_a_contradiction() -> None:
    examples = [
        make("We tested 12 mice."),
        make("We tested 30 mice!", paper="PMC2"),
        make("It was cold.", "findings"),
        make("It was cold.", "other"),
    ]
    assert remove_repeats(examples) == examples[:1]


def test_no_paper_and_no_field_takes_over() -> None:
    many = [make(f"Sentence {'x' * n}", paper=f"PMC{n // 5}") for n in range(50)]
    few = [make("One about history", paper="PMC900", field="Arts")]
    chosen = choose(many + few)
    assert len(chosen) == 21  # Two from each of the ten papers, and the one about history.
    assert few[0] in chosen


def test_refuses_a_paper_in_both_training_and_test() -> None:
    first = make("One sentence.")
    second = Example("Another sentence.", "other", "Physics", "heading", "", "PMC1", "elsewhere")
    with pytest.raises(SystemExit, match="more than one"):
        check([first, second])


def test_every_guess_is_a_known_label() -> None:
    assert {one.label for one in find_examples(PAPER, "PMC1", "Arts")} <= set(LABELS)
