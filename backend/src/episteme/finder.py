"""Choosing which sentences of a paper the AI gets to read.

This is a simple stand-in. The model we train ourselves will replace find_sentences: it will say
for each sentence whether it is about the dataset, the methods, the limitations and so on. Nothing
else in Episteme has to change for that.
"""

import re

from episteme.sentences import Sentence

# Nearly every paper is shorter than this, and then the AI reads all of it. Longer texts, such as
# a thesis, would use up the free allowance.
MOST_WORDS = 25_000

BEST_SECTIONS = {"abstract", "limitations", "conclusion"}
TELLING_WORDS = re.compile(
    r"\b(?:we|our|this (?:study|paper|work|article|review)|aims?|objective|purpose|hypothes[ie]s|"
    r"datasets?|data|samples?|participants|collected|measured|analy[sz]ed|method|approach|"
    r"algorithm|model|results?|found|show(?:s|ed)?|significant(?:ly)?|limitations?|however|"
    r"future|further (?:research|work|studies)|assum(?:e|ed|ing|ptions?))\b",
    re.IGNORECASE,
)


def find_sentences(sentences: list[Sentence]) -> list[Sentence]:
    """Return the sentences worth reading, in the order of the paper."""
    if sum(_count_words(one) for one in sentences) <= MOST_WORDS:
        return sentences
    ranked = sorted(range(len(sentences)), key=lambda place: -_score(sentences[place]))
    chosen = set()
    words = 0
    for place in ranked:
        words += _count_words(sentences[place])
        if words > MOST_WORDS:
            break
        chosen.add(place)
    return [sentences[place] for place in sorted(chosen)]


def _score(sentence: Sentence) -> int:
    different_words = {word.lower() for word in TELLING_WORDS.findall(sentence.text)}
    return len(different_words) + 3 * (sentence.section in BEST_SECTIONS)


def _count_words(sentence: Sentence) -> int:
    return len(sentence.text.split())
