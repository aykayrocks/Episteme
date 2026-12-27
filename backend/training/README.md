# Training data for the sentence sorter

The sentence sorter is a model that reads one sentence of a paper and says which part of the profile
it belongs to. This folder prepares the sentences it learns from. It does not train anything.

The data itself is not in Git, because it is large. Make it again with:

```powershell
cd C:\dev\episteme\backend
uv run python training/build_data.py
```

This downloads about 2.5 GB the first time, into `training/downloads`. The result goes into
`training/data`.

## The labels

They are the parts of the profile in `profile.py`, and `other`.

| Label | Meaning |
|---|---|
| `research_question` | The question the study asks, or the hypothesis it tests |
| `objective` | What the authors set out to do |
| `methodology` | The type of study and its main steps |
| `dataset` | What was studied: data, people, animals, texts, materials |
| `techniques` | A named technique, algorithm, instrument or test |
| `evaluation` | How the authors judged their results |
| `findings` | What they found |
| `limitations` | Weaknesses the authors admit |
| `future_work` | What should be studied next |
| `other` | Background, earlier studies, ethics |

Two parts of the profile are missing. `region` is a fact inside a sentence, not a kind of sentence.
`assumptions` almost never have a heading of their own, so our rules cannot find them.

## Where the labels come from

Nobody labelled most of these sentences by hand. Authors sort their own text: what stands under
"Limitations" is usually a limitation. `label_rules.py` turns such headings into labels and drops
sentences that do not look right. This is called **weak labelling**. It is quick and free, but some
labels are wrong. The column `source` says how each label was found:

| `source` | Meaning |
|---|---|
| `heading` | The heading gave the label |
| `wording` | The heading was vague, so the words decided, such as "we hypothesized" |
| `human` | A person chose it. Only in the sentences from CSAbstruct |

## Training

`train_sentence_sorter.ipynb` trains the model step by step, with an explanation above each step. Open
it in [Google Colab](https://colab.research.google.com), which is free, or in Jupyter with
scikit-learn, pandas and matplotlib. It asks for `training-data.zip`: train.csv, validation.csv and
test.csv in one zip file.

`fine_tune_scibert.ipynb` is the second model. It trains [SciBERT](https://github.com/allenai/scibert)
(Apache 2.0) on the same sentences, and compares it with the first model on the same practice set. It
needs a GPU, which Colab lends for free when it has one left.

The first model got 50% of 98 hand-labelled sentences right, and 76.7% of `test.csv`. That gap is why
`test.csv` is not the real exam.

## What to know before training

- **Only `text` goes into the model.** `heading` gives the answer away, and it is there for checking.
- **`test.csv` is not the real exam.** The same rules labelled it, so a model that copies our rules
  scores well on it. The real exam is a set labelled by hand.
- **Some labels have a giveaway word.** 85% of the `future_work` sentences contain "future" or
  "further", and 82% of the `research_question` sentences contain "hypothes..." or "predict...". The
  model may learn the word and not the meaning.
- **A paper is in one file only.** Sentences from one paper are alike, and a model that has seen half
  a paper in training would find the other half too easy.

## What is in it

31,518 sentences from 20,000 papers, in all 26 fields of [OpenAlex](https://openalex.org).

| Label | Training | Validation | Test | Right in a sample of 30 | Fewest in one field |
|---|---|---|---|---|---|
| `research_question` | 2,363 | 325 | 312 | 26 | 37, chemical engineering |
| `objective` | 2,841 | 343 | 316 | 28 | 115 |
| `methodology` | 2,798 | 368 | 334 | 24 | 98, materials science |
| `dataset` | 2,389 | 308 | 303 | 24 | 22, chemical engineering |
| `techniques` | 2,372 | 347 | 281 | 25 | 85, earth sciences |
| `evaluation` | 2,041 | 239 | 238 | 22 | 11, materials science |
| `findings` | 2,778 | 362 | 360 | 25 | 115 |
| `limitations` | 2,434 | 284 | 282 | 23 | 12, materials science |
| `future_work` | 2,367 | 306 | 327 | 25 | 115 |
| `other` | 2,774 | 361 | 365 | 29 | 115 |

- **About 5 in 6 labels look right.** Claude read 30 random sentences of each label and agreed with
  251 of 300. Claude also wrote the rules, so do not take this number as proof.
- **Thin places.** Chemical engineering, materials science and energy have few examples of
  `evaluation`, `limitations`, `dataset` and `research_question`.
- **Leaning towards life science.** PubMed Central mostly holds papers about life and health. Even
  its papers on history or economics are often about health.
- **Only English**, and only papers from 2015 to 2025.
- **No sentence appears twice**, not even with other numbers in it. 2 pairs that are nearly the same
  are split between training and test or validation.

## Sources and licences

Checked at the source on 24 December 2026.

| Source | Licence | Used? |
|---|---|---|
| [PubMed Central](https://pmc.ncbi.nlm.nih.gov/tools/pmcaws), papers marked CC BY or CC0 | CC BY, CC0 | Yes. `credits.csv` names every paper, as CC BY asks |
| [CSAbstruct](https://github.com/allenai/sequential_sentence_classification) | Apache 2.0 | Yes, at most 500 sentences for each label, because it is all computer science |
| [SciDMT](https://huggingface.co/datasets/jopan/SciDMT) | Apache 2.0 | No. It marks names of datasets and methods, not kinds of sentences, and covers machine learning only |
| [MuLMS-AZ](https://github.com/boschresearch/mulms-az-codi2023) | CC BY-SA 4.0 | No. Materials science only, and whatever we mix it with would have to carry the same licence |
| [Sci-Sentence](https://github.com/fcobolanos/Classifying-the-Components-of-a-Literature-Review) | CC BY 4.0 | No. Its labels describe sentences in literature reviews |
| [BAGELS limitations](https://huggingface.co/datasets/IbrahimAlAzhar/limitation-generation-dataset-bagels) | "Other", not named | No. Only the article about it is CC BY |
| [Limitation recognizer](https://github.com/kilicogluh/limitation-recognizer) | MIT | No. Medicine only, and its columns are not explained |
| [PubMed RCT](https://github.com/Franck-Dernoncourt/pubmed-rct) | None given | No |
| [CFS3](https://github.com/Alab-NII/CFS3) | CC BY-NC 4.0 | No. Not for commercial use |

PubMed Central asks us to say this: the articles come from the U.S. National Library of Medicine,
which does not endorse Episteme, and our copy may not be the latest version.

## Files

| File | What it does |
|---|---|
| `build_data.py` | Downloads the papers and writes the data |
| `label_rules.py` | Decides the label of a sentence |
| `papers_used.csv` | The papers, and the field of each one |
| `choose_papers.py` | How the papers were chosen. Only needed to start again with others |
