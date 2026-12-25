"""Deciding which part of the profile a sentence belongs to, without reading it by hand.

Authors sort their own sentences: whatever stands under the heading "Limitations" is nearly always
a limitation. These rules turn such headings into labels. They are right most of the time, not
always, so this is called weak labelling. Where a heading is vague, the rules also look at the
wording, and when in doubt they give no label at all.
"""

import re
from dataclasses import dataclass

LABELS = (
    "research_question",
    "objective",
    "methodology",
    "dataset",
    "techniques",
    "evaluation",
    "findings",
    "limitations",
    "future_work",
    "other",  # Background, earlier studies, ethics: nothing a profile needs.
)


@dataclass(frozen=True)
class Place:
    """Where a sentence stands in its paper."""

    is_abstract: bool
    # From the outermost heading to the innermost, such as ("Methods", "Participants").
    headings: tuple[str, ...]


@dataclass(frozen=True)
class Guess:
    label: str
    # "heading": the heading gave the label, and the words were only used to drop doubtful ones.
    # "wording": the heading was vague, so the label comes from the words of the sentence.
    # A model can look clever on "wording" sentences just by learning our own rules back.
    source: str


def _any(*names: str) -> re.Pattern[str]:
    return re.compile("|".join(names))


STUDY = r"(?:the |this |our )?(?:present |current )?(?:study|research|paper|work)"
FUTURE_NAMES = (
    r"(?:(?:suggestions|recommendations|directions|implications) for )?"
    r"(?:future|further) (?:research|works?|directions?|stud(?:y|ies)|perspectives?|"
    r"research directions?|developments?|recommendations?)"
)
# The whole heading must match, in lower case and without its number.
HEADINGS = [
    ("research_question", _any(
        r"(?:research |study )?(?:questions?|hypothes[ie]s)",
        r"research questions? and hypothes[ie]s|hypothes[ie]s and research questions?",
        r"(?:the )?(?:present|current) study: hypothes[ie]s",
    )),
    ("objective", _any(
        r"(?:(?:study|research|main|specific) )?(?:aims?|objectives?|purposes?|goals?)"
        rf"(?: of {STUDY})?",
        r"objective\(s\)|aims? and objectives?|purpose of (?:the )?review",
    )),
    ("dataset", _any(
        r"(?:study |research )?(?:participants|subjects|patients|population|sample|animals|"
        r"cohort)(?: (?:and|&) (?:participants|sample|patients|sampling|"
        r"recruitment|population))?",
        r"(?:the )?data(?: ?sets?| sources?| collection| description| acquisition)?|corpus",
        r"data sets? description|description of (?:the )?data ?sets?|datasets",
        r"(?:plant|biological) materials?|samples|specimens|sample collection|experimental animals",
        r"participants? (?:characteristics|recruitment)|sample characteristics|sampling",
    )),
    ("evaluation", _any(
        r"(?:(?:main|primary|secondary|key) )?outcomes?(?: and)? measures?(?:ments)?",
        r"main outcomes? and measures?|(?:primary|secondary) (?:outcomes?|endpoints?)|outcomes",
        r"(?:performance |model |experimental )?evaluation(?: (?:metrics?|criteria|measures?|"
        r"indicators?|index|indices|methods?))?",
        r"(?:performance|assessment) (?:metrics?|measures?|indicators?|criteria|assessment)",
        r"(?:model|method|analytical method) (?:validation|performance)|cross.validation",
        r"validity and reliability|reliability and validity|robustness (?:tests?|checks?)",
    )),
    ("techniques", _any(
        r"statistical (?:analys[ei]s|methods?|tests?)|statistics|data analys[ei]s and statistics",
        r"software|algorithms?|(?:proposed )?(?:algorithm|model|network) (?:architecture|design)",
        r"instrument(?:s|ation)|apparatus|equipment|(?:theoretical|conceptual) framework",
        r"feature (?:extraction|selection)|regression analysis|principal component analysis",
        r"(?:machine|deep) learning (?:models?|methods?|algorithms?)|computational details",
        r"(?:quantitative )?real.time (?:rt.)?pcr|rt.?qpcr|qrt.pcr|flow cytometry",
        r"scanning electron microscopy(?: \(sem\))?|western blot(?:ting)?(?: analysis)?",
        r"molecular (?:docking|dynamics simulations?)|structural equation model(?:l?ing)?",
        r"thematic analysis|content analysis|econometric (?:model|methods?)|loss function",
    )),
    ("limitations", _any(
        rf"(?:(?:study|main|potential|research) )?limitations?(?: of {STUDY})?",
    )),
    ("future_work", _any(FUTURE_NAMES, r"outlook|future outlook")),
    ("methodology", _any(
        r"(?:study|research|experimental|trial|overall) (?:design|procedures?|protocol|approach)",
        r"design|procedures?|methodology|research method(?:s|ology)?|study design and setting",
        r"design and procedures?|experimental set.?up|data collection procedures?",
    )),
]  # fmt: skip
ABSTRACT_HEADINGS = [
    ("methodology", _any(
        r"methods?|(?:materials? and |patients and )?methods?|methodology|(?:study )?design",
        r"design/methodology/approach|methods/design|experimental approach",
    )),
    ("findings", _any(r"results?|(?:key |main )?(?:results|findings)")),
    ("evaluation", _any(r"measurements|main measures")),
]  # fmt: skip
# Below these main headings, every subsection counts, whatever its name.
RESULTS = _any(r"results?|(?:main |key |principal )?findings|experimental results?|main results")
BACKGROUND = _any(
    r"introduction|(?:theoretical |research )?background|related works?|literature review",
    r"context|rationale|introduction and background",
)
MIXED_LIMITS = _any(r".*\blimitations?\b.*")
MIXED_FUTURE = _any(r".*\bfuture\b.*", r"(?:general )?discussions?.*", r"conclu(?:sion|ding).*")
MIXED_AIMS = _any(r".*\b(?:aims?|purpose|objectives?)\b.*", r"(?:the )?(?:present|current) study")
ETHICS = _any(
    r"(?:research |human )?ethic(?:s|al).*|informed consent.*",
    r"(?:clinical )?trial registration.*",
)
NOT_FINDINGS = _any(
    r".*(?:characteristics|demographics?|descriptive|participants|sample|measurement model|"
    r"preliminary|discussion|method|limitation|hypothes|study \d|experiment \d).*"
)

# Sentences in "Results", "Methods" and "Discussion" explain a hypothesis or use a finished result.
AFTER_THE_QUESTION = _any(
    r".*\b(?:results?|discussions?|conclusions?|conclud\w+|methods?|methodology|experiments?|"
    r"experimental|findings|summary)\b.*"
)

ETHICS_WORDS = re.compile(
    r"\b(?:ethic(?:s|al)|informed consent|written consent|helsinki|institutional review|"
    r"review board|consented|gave (?:their )?consent|IACUC|animal care|permissions?|"
    r"guidelines?|approved by)\b", re.IGNORECASE,
)  # fmt: skip
QUESTION_WORDS = re.compile(
    r"\bwe (?:therefore |also |further |thus |then )?(?:hypothesi[sz]ed?|predict(?:ed)? that)\b"
    r"|\b(?:our|the|following) (?:main |primary |central |first |second |third |research |two |"
    r"three |four )*(?:research questions?|hypothes[ie]s) (?:is|are|was|were|that|guid)"
    r"|\bresearch questions?\b.{0,60}[:?]"
    r"|^\(?(?:RQ|H|Hypothesis|Research question) ?[1-9]\d?[a-d]?\b"
    r"|\bit (?:is|was) hypothesi[sz]ed that\b", re.IGNORECASE,
)  # fmt: skip
# "Hypothesis 1 was supported" is a finding, not the question itself.
ANSWERED = re.compile(
    r"\b(?:support(?:s|ed|ing)?|confirm(?:s|ed|ing)?|reject(?:s|ed)?|accept(?:s|ed)?|"
    r"tested|consistent with|in line with|previous|prior)\b", re.IGNORECASE,
)  # fmt: skip
AIM_WORDS = re.compile(
    r"^(?:Here(?:in)?,? |Thus,? |Therefore,? |Hence,? )?(?:To|This (?:study|paper|article|work|"
    r"review|research)) [a-z]+"
    r"|\b(?:aim(?:s|ed)?|objectives?|purpose|goals?|sought|set out|intend(?:s|ed)?) "
    r"(?:of|to|is|was|were|are|at)\b"
    r"|\bwe (?:here |therefore |then |thus )?(?:investigat|examin|explor|assess|evaluat|compar|"
    r"determin|stud(?:y|ied)|analy[sz]|test|propos|present|develop|describ)", re.IGNORECASE,
)  # fmt: skip
# Clear enough to find an aim in the middle of an introduction.
CLEAR_AIM = re.compile(
    r"\b(?:aims?|objectives?|purpose|goal) of (?:this|the (?:present|current)|our) (?:study|paper|"
    r"article|work|review|research)\b|\b(?:this|the present|the current|our) (?:study|paper|"
    r"article|work|review|research) (?:aim(?:s|ed)|seeks|sought|set out|intends) to\b",
    re.IGNORECASE,
)  # fmt: skip
DATA_WORDS = re.compile(
    r"\b(?:participants?|patients|subjects|respondents|students|pupils|people|children|adults|individuals|women|"
    r"men|nurses|teachers|households|farmers|firms|companies|countries|mice|rats|dogs|cats|cows|"
    r"horses|pigs|animals|plants|seeds|leaves|samples?|specimens?|isolates|strains?|images|scans|"
    r"records|articles|texts|corpus|documents|interviews|questionnaires|data|data ?sets?|database|"
    r"observations|cases|controls)\b", re.IGNORECASE,
)  # fmt: skip
GATHERED = re.compile(
    r"\d|\b(?:recruit|collect|obtain|select|includ|enrol|consist|compris|contain|download|drawn|"
    r"purchas|acquir|gather|deriv|sampled|retriev|provided by)", re.IGNORECASE,
)  # fmt: skip
CARE = re.compile(
    r"\b(?:housed|kept|acclimati[sz]\w*|fed|ad libitum|anesthe\w*|anaesthe\w*|euthani[sz]\w*|"
    r"ARRIVE|sacrificed|incubated|centrifug\w*|homogeni[sz]\w*|stored|washed|"
    r"filtered|pre-?tested|imput(?:ed|ation)|significant\w*|differences?)\b", re.IGNORECASE,
)  # fmt: skip
TECHNIQUE_WORDS = re.compile(
    r"\b(?:tests?|regressions?|an[ac]ova|software|algorithms?|package|version|models?|networks?|"
    r"microscop\w*|spectro\w*|chromatograph\w*|pcr|cytomet\w*|blot\w*|theory|framework|scale|"
    r"questionnaire|inventory|correlation|estimat\w+|analys[ei]s|method|functional|simulations?)\b",
    re.IGNORECASE,
)
USED = re.compile(
    r"\b(?:us(?:ed|ing|es?)|perform(?:ed)?|appl(?:y|ied)|employ(?:s|ed)?|conduct(?:ed)?|"
    r"carried out|based on|adopt(?:s|ed)?|implement(?:s|ed)?|via|fitted|calculated|utili[sz]ed|"
    r"computed|estimated|analy[sz]ed)\b", re.IGNORECASE,
)  # fmt: skip
# What the authors did ("were divided", "we asked"), or the name of a type of study.
ACTION = re.compile(
    r"\b(?:we|was|were|been|be|is|are) (?:\w+ly |then |also |first )?(?:\w+(?:ed|wn|en|ept|ade)|"
    r"ran|chose|gave|took|built|set|asked)\b|\b(?:design|trial|cohort|cross-sectional|qualitative|"
    r"quantitative|case.control|retrospective|prospective|survey(?:ed)?|interviews?|randomi[sz]ed|"
    r"mixed.methods?|experiments?|protocol)\b", re.IGNORECASE,
)  # fmt: skip
STATISTICS = re.compile(
    r"\b(?:tests? (?:was|were)|regression|an[ac]ova|SPSS|Stata|GraphPad|statistical(?:ly)?|"
    r"p ?[<≤] ?0?\.\d+)\b", re.IGNORECASE,
)  # fmt: skip
JUDGING_WORDS = re.compile(
    r"\b(?:measur\w+|metrics?|evaluat\w+|assess\w*|accuracy|precision|recall|sensitivity|"
    r"specificity|f1\S*|auc|rmse|mae|errors?|outcomes?|endpoints?|validat\w+|validity|"
    r"reliab\w+|criteri\w+|scor\w+|robust\w*|cronbach\S*|cross-validation|indicators?|index|"
    r"indices|compar\w+|baselines?)\b", re.IGNORECASE,
)  # fmt: skip
FOUND_WORDS = re.compile(
    r"\b(?:show(?:s|ed|n)?|found|reveal(?:s|ed)?|indicat(?:e|es|ed)|demonstrat(?:e|es|ed)|"
    r"observed|significant(?:ly)?|associated|correlat(?:ed|ion)|differ(?:s|ed|ence|ences)?|"
    r"higher|lower|greater|larger|smaller|fewer|more|less|better|worse|increas\w+|decreas\w+|"
    r"reduc\w+|improv\w+|highest|lowest|most|reported|reached|yielded|identified|exhibit(?:s|ed)?)"
    r"\b|\d ?%|p ?[<=] ?0?\.\d", re.IGNORECASE,
)  # fmt: skip
# "Table 2 shows the results" points at a finding, and "was measured with" tells how it was made.
NOT_A_FINDING = re.compile(
    r"^(?:As (?:shown|seen)|The results (?:are|of)|"
    r"(?:Supplementary )?(?:Table|Fig(?:ure|\.)?) ?S?\d)"
    r"|\b(?:are|is) (?:shown|presented|listed|given|summari[sz]ed|displayed) in\b"
    r"|\b(?:was|were) (?:performed|conducted|carried out|calculated|used to|measured using|"
    r"optimi[sz]ed)\b|\b(?:we|was|were) (?:then |next |further |also )?(?:used|tested|"
    r"investigated|examined|analy[sz]ed|performed|assessed|evaluated)\b", re.IGNORECASE,
)  # fmt: skip
# A raised number glued to a word, as in "pupils4". It would hide the word from the rules.
REFERENCE = re.compile(r"(?<=[a-z])\d+(?:[,–-]\d+)*")
# "The protocol is described elsewhere" sends the reader away without saying anything.
POINTER = re.compile(
    r"\b(?:shown|presented|displayed|listed|given|summari[sz]ed|described|reported|provided|found|"
    r"detailed|outlined) (?:in (?:detail |the )?(?:section|table|fig|supplement|appendix|previous)|"
    r"elsewhere|previously|below|above|here)|\bsections? \d|^(?:Table|Fig(?:ure|\.)?) ?S?\d",
    re.IGNORECASE,
)
CITATION = re.compile(r"\[\d[\d, –-]*\]|\b(?:19|20)\d\d[a-z]?\)|et al\.")
FUTURE_WORDS = re.compile(
    r"\b(?:future|further|additional|more|subsequent) (?:[a-z-]+ ){0,2}(?:research(?:ers)?|"
    r"stud(?:y|ies)|works?|investigations?|experiments?|trials?|analys[ei]s)\b"
    r"|\bin (?:the |our )?future\b|\bremains? to be\b", re.IGNORECASE,
)  # fmt: skip
FUTURE_HINT = re.compile(r"\b(?:future|further)\b", re.IGNORECASE)
ADVICE = re.compile(
    r"\b(?:should|could|will|would|needs?|needed|may|might|must|can|required?|necessary|warrant|"
    r"warranted|plan|recommend(?:ed)?|remains?|encouraged?)\b", re.IGNORECASE,
)  # fmt: skip
LIMIT_WORDS = re.compile(
    r"\b(?:limit(?:ed|ation|ations|s|ing)?|not|cannot|lack(?:s|ed|ing)?|absence|only|small|"
    r"bias(?:ed|es)?|generali[sz]\w*|single|self-report\w*|cross-sectional|caution|unable|"
    r"weakness(?:es)?|drawbacks?|shortcomings?|flaws?|missing|unmeasured|confound\w*|errors?|"
    r"(?:over|under)(?:estimat|represent)\w*|(?:may|might|could) (?:have|be|lead|affect|reflect)|"
    r"difficult\w*|restricted|rather than|relatively|dependent on|unclear|uncertain\w*)\b",
    re.IGNORECASE,
)
STRENGTH_WORDS = re.compile(
    r"\b(?:strengths?|strengthen(?:s|ed)?|advantages?|to our knowledge|"
    r"despite (?:these|this|the|its|some|several) limitations?|"
    r"notwithstanding|nevertheless|first (?:study|time) )\b", re.IGNORECASE,
)  # fmt: skip
OWN_STUDY = re.compile(
    r"\b(?:we|our|us|(?:this|the (?:present|current)) (?:study|paper|article|work|review|report|"
    r"research|manuscript|section))\b", re.IGNORECASE,
)  # fmt: skip


def guess_label(text: str, place: Place, is_alone: bool = False) -> Guess | None:
    """Return the label of a sentence, or None if the rules cannot tell.

    is_alone says that the sentence is the only one below its heading.
    """
    text = REFERENCE.sub("", text)
    names = [_simplify(one) for one in place.headings]
    inner = names[-1] if names else ""
    if not inner:
        return None
    if ETHICS.fullmatch(inner):
        return Guess("other", "heading")
    if ETHICS_WORDS.search(text):
        return None

    label = _look_up(inner, HEADINGS)
    if label is None and place.is_abstract:
        label = _look_up(inner, ABSTRACT_HEADINGS)
    is_result = bool(RESULTS.fullmatch(names[0])) or names[0].startswith(("result", "discussion"))
    looks_ahead = bool(FUTURE_WORDS.search(text) and ADVICE.search(text))

    if label == "research_question" or QUESTION_WORDS.search(text):
        if ANSWERED.search(text) or not (QUESTION_WORDS.search(text) or text.endswith("?")):
            return None
        if label == "research_question":
            return Guess(label, "heading")
        is_late = any(AFTER_THE_QUESTION.fullmatch(one) for one in names)
        return None if is_late else Guess("research_question", "wording")
    if label == "limitations" or MIXED_LIMITS.fullmatch(inner):
        if looks_ahead:
            return Guess("future_work", "wording")
        if FUTURE_HINT.search(text):
            return None
        if STRENGTH_WORDS.search(text) or (CITATION.search(text) and not OWN_STUDY.search(text)):
            return None
        source = "heading" if label else "wording"
        return Guess("limitations", source) if LIMIT_WORDS.search(text) else None
    if label:
        is_sure = _fits(label, text, place.is_abstract, is_result, is_alone)
        return Guess(label, "heading") if is_sure else None

    if looks_ahead:
        return Guess("future_work", "wording") if MIXED_FUTURE.fullmatch(inner) else None
    if MIXED_AIMS.fullmatch(inner):
        return Guess("objective", "wording") if AIM_WORDS.search(text) else None
    if RESULTS.fullmatch(names[0]):
        is_vague = any(NOT_FINDINGS.fullmatch(one) for one in names)
        is_sure = not is_vague and _fits("findings", text, False, True, is_alone)
        return Guess("findings", "heading") if is_sure else None
    if BACKGROUND.fullmatch(names[0]):
        if CLEAR_AIM.search(text):
            return Guess("objective", "wording")
        if not any(one.search(text) for one in (OWN_STUDY, AIM_WORDS, POINTER)):
            return Guess("other", "heading")
    return None


def _fits(label: str, text: str, is_abstract: bool, is_result: bool, is_alone: bool) -> bool:
    """Say whether a sentence really is what its heading promises.

    Below "Participants", for example, authors also write how they fed the animals.
    """
    match label:
        case "objective":
            return is_alone or bool(AIM_WORDS.search(text))
        case "future_work":
            return is_alone or bool(ADVICE.search(text))
        case "dataset":
            # The number in "[12]" is not the size of a sample.
            text = CITATION.sub("", text)
            return bool(DATA_WORDS.search(text) and GATHERED.search(text)) and not (
                CARE.search(text) or POINTER.search(text)
            )
        case "techniques":
            return not is_result and bool(TECHNIQUE_WORDS.search(text) and USED.search(text))
        case "evaluation":
            return not is_result and bool(JUDGING_WORDS.search(text)) and not POINTER.search(text)
        case "methodology":
            unwanted = (STATISTICS, POINTER, CLEAR_AIM, CITATION)
            return (
                not is_result
                and bool(ACTION.search(text))
                and not any(one.search(text) for one in unwanted)
            )
        case "findings":
            # An abstract has no room for anything but the findings themselves.
            return bool(FOUND_WORDS.search(text)) and (
                is_abstract or not (NOT_A_FINDING.search(text) or CITATION.search(text))
            )
    return True


def _look_up(heading: str, rules: list[tuple[str, re.Pattern[str]]]) -> str | None:
    return next((label for label, names in rules if names.fullmatch(heading)), None)


def _simplify(heading: str) -> str:
    """Turn "2.1. Study Design:" into "study design"."""
    text = re.sub(
        r"^(?:\d+(?:\.\d+)*|[IVX]+|[A-Za-z])[.)]\s*|^\d+(?:\.\d+)*\s+", "", heading.strip()
    )
    return " ".join(text.lower().replace("‐", "-").split()).strip(" .:")
