"""Recognising the headings of a paper, so we know which part a sentence comes from."""

import re

FRONT = "front"  # Everything before the first heading: title, authors and often the abstract.
OTHER = "other"  # A section with a name of its own, such as "The empirical wavelet transform".
BACK = "back"  # References, funding and other text that is not about the study.

# The first match wins, so "Results and discussion" counts as results.
KINDS = [
    ("abstract", r"abstract|summary"),
    ("introduction", r"introduction|background|related works?|literature review"),
    (
        "methods",
        r"(?:(?:materials?|patients|subjects|participants|study design) (?:and|&) )?"
        r"(?:methods?|methodology)(?: and (?:materials?|analysis|design|data))?"
        r"|experiments?|experimental(?: (?:section|setup|design|procedures?|methods?))?"
        r"|study design|data(?: and methods?)?",
    ),
    (
        "results",
        r"results?(?: (?:and|&) (?:discussions?|analysis|evaluation))?|findings|evaluation"
        r"|experiments? and (?:results?|discussions?)|experimental results?",
    ),
    ("limitations", r"(?:study |strengths and )?limitations?(?: (?:and|of) [a-z ]{3,40})?"),
    (
        "conclusion",
        r"conclusions?(?: (?:and|&) [a-z ]{3,40})?|concluding remarks"
        r"|future (?:work|directions?)",
    ),
    ("discussion", r"(?:general )?discussions?(?: (?:and|&) [a-z ]{3,40})?"),
    (
        BACK,
        r"references(?: and notes)?|bibliography|literature cited|works cited"
        r"|acknowledge?ments?|funding(?: [a-z]+)?|authors?['’]?s? contributions?|appendix.{0,40}"
        r"|(?:data|code)(?: and (?:data|code|materials?))? availability(?: statement)?"
        r"|(?:supplementary|supporting|supplemental) (?:materials?|information|data|files?)"
        r"|(?:declarations? of )?(?:conflicts?|competing|declaration) (?:of )?interests?"
        r"(?: statement)?"
        r"|ethics(?: .{3,45})?|abbreviations|publisher['’]s note|disclosures?|orcid"
        r"|additional information",
    ),
]  # fmt: skip
NUMBER = r"(?:(?:\d{1,2}(?:\.\d{1,2}){0,3}|[IVX]{1,4})[.)]?\s+)?"
KNOWN = [(kind, re.compile(f"{NUMBER}(?:{names})[:.]?", re.IGNORECASE)) for kind, names in KINDS]
NUMBERED = re.compile(r"(\d{1,2})((?:\.\d{1,2}){0,3})\.?\s+[A-Z][^.!?]{2,75}[^\s.,;:!?\-]")


def heading_kind(line: str, before: str) -> str | None:
    """Return the kind of section this line starts, or None if it is not a heading.

    A subheading such as "2.1 Participants" returns "", which means "still the same section".
    """
    if line[0].isupper() or line[0].isdigit():
        for kind, names in KNOWN:
            if names.fullmatch(line):
                return kind
    # A numbered line is a heading only if the text before it has ended.
    if (match := NUMBERED.fullmatch(line)) and (not before or before[-1] in ".?!:)"):
        return "" if match[2] else OTHER
    return None
