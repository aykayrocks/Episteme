"""Check that we understand the many ways to point to a paper."""

import pytest

from episteme.links import Identifier, UnknownLink, Words, read_input

LIAR = "10.18653/v1/p17-2067"
LIAR_ARXIV = "10.48550/arxiv.1705.00648"


@pytest.mark.parametrize(
    ("text", "kind", "value"),
    [
        ("https://doi.org/10.18653/v1/P17-2067", "doi", LIAR),
        ("https://doi.org/10.18653/v1/P17-2067/", "doi", LIAR),
        ("  doi: 10.18653/v1/P17-2067. ", "doi", LIAR),
        ("https://aclanthology.org/P17-2067/", "doi", LIAR),
        ("https://aclanthology.org/P17-2067.pdf", "doi", LIAR),
        ("https://arxiv.org/abs/1705.00648v1", "doi", LIAR_ARXIV),
        ("arxiv.org/pdf/1705.00648.pdf", "doi", LIAR_ARXIV),
        ("arXiv:1705.00648", "doi", LIAR_ARXIV),
        ("1705.00648v2", "doi", LIAR_ARXIV),
        ("https://arxiv.org/abs/hep-th/9901001", "doi", "10.48550/arxiv.hep-th/9901001"),
        ("https://openalex.org/works/w2611921107", "openalex", "W2611921107"),
        ("https://pubmed.ncbi.nlm.nih.gov/29590045/", "pmid", "29590045"),
        ("https://pmc.ncbi.nlm.nih.gov/articles/PMC3084216/", "pmcid", "PMC3084216"),
        (
            "https://www.nature.com/articles/s41586-021-03819-2.pdf?x=1",
            "doi",
            "10.1038/s41586-021-03819-2",
        ),
        (
            "https://link.springer.com/content/pdf/10.1007%2Fs11042-023-17377-4.pdf",
            "doi",
            "10.1007/s11042-023-17377-4",
        ),
        (
            "https://www.frontiersin.org/articles/10.3389/fpsyg.2020.00001/full",
            "doi",
            "10.3389/fpsyg.2020.00001",
        ),
        (
            "https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0185809",
            "doi",
            "10.1371/journal.pone.0185809",
        ),
        (
            "https://www.biorxiv.org/content/10.1101/2020.01.30.927871v2.full.pdf",
            "doi",
            "10.1101/2020.01.30.927871",
        ),
        (
            "https://doi.org/10.1016/S0076-6879(04)83004-0",
            "doi",
            "10.1016/s0076-6879(04)83004-0",
        ),
        (
            "https://scholar.google.com/scholar_url?url=https://arxiv.org/pdf/1705.00648&hl=en",
            "doi",
            LIAR_ARXIV,
        ),
        ("https://www.google.com/url?q=https://arxiv.org/abs/1705.00648&sa=D", "doi", LIAR_ARXIV),
        ("https://huggingface.co/papers/1705.00648", "doi", LIAR_ARXIV),
        ("https://www.alphaxiv.org/abs/1705.00648", "doi", LIAR_ARXIV),
        ("arXiv:1705.00648v1 [cs.CL]", "doi", LIAR_ARXIV),
        ("arXiv 1705.00648", "doi", LIAR_ARXIV),
        ("https://www.aclweb.org/anthology/P17-2067/", "doi", LIAR),
        ("doi:https://doi.org/10.18653/v1/P17-2067", "doi", LIAR),
        ("Wang, W. Y. (2017). Liar, liar. https://doi.org/10.18653/v1/P17-2067.", "doi", LIAR),
        ("https://www.ncbi.nlm.nih.gov/pubmed/21376230", "pmid", "21376230"),
        ("https://europepmc.org/article/MED/21376230", "pmid", "21376230"),
        ("https://europepmc.org/article/PMC/PMC7270491", "pmcid", "PMC7270491"),
        ("PMCID: PMC7270491", "pmcid", "PMC7270491"),
        ("pmid 21376230", "pmid", "21376230"),
        ("W2611921107", "openalex", "W2611921107"),
        ("https://www.jstor.org/stable/1885099", "doi", "10.2307/1885099"),
        (
            "https://papers.ssrn.com/sol3/papers.cfm?abstract_id=3048994",
            "doi",
            "10.2139/ssrn.3048994",
        ),
        ("https://www.bmj.com/content/372/bmj.n71", "doi", "10.1136/bmj.n71"),
        (
            "https://www.thelancet.com/journals/lancet/article/PIIS0140-6736(20)30183-5/fulltext",
            "doi",
            "10.1016/s0140-6736(20)30183-5",
        ),
        (
            "https://pubs.rsc.org/en/content/articlelanding/2014/cs/c4cs00032c",
            "doi",
            "10.1039/c4cs00032c",
        ),
        ("https://www.hindawi.com/journals/jnm/2014/498420/", "doi", "10.1155/2014/498420"),
        ("https://elifesciences.org/articles/07157", "doi", "10.7554/elife.07157"),
        ("https://www.nber.org/papers/w24541", "doi", "10.3386/w24541"),
        ("https://zenodo.org/records/3509134", "doi", "10.5281/zenodo.3509134"),
    ],
)
def test_finds_the_id_in_a_link(text: str, kind: str, value: str) -> None:
    assert read_input(text) == Identifier(kind, value)


@pytest.mark.parametrize(
    ("text", "words"),
    [
        ("  sleep   and memory ", "sleep and memory"),
        ("and/or logic", "and/or logic"),
        ("arxiv papers", "arxiv papers"),
        ("COVID-19: a review", "COVID-19: a review"),
        ("https://scholar.google.co.in/scholar?hl=en&q=fake+news", "fake news"),
    ],
)
def test_other_text_is_a_topic(text: str, words: str) -> None:
    assert read_input(text) == Words(words)


@pytest.mark.parametrize(
    "link",
    [
        "https://www.sciencedirect.com/science/article/pii/S0306457321001102",
        "https://scholar.google.com/citations?user=abc",
        "https://example.com",
        "https://[broken",
    ],
)
def test_explains_a_link_without_an_id(link: str) -> None:
    with pytest.raises(UnknownLink):
        read_input(link)
