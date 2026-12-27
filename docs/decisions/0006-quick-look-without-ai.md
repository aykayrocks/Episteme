# 6. Find the aim and future work by their wording

Date: 2026-12-27

A student without a Gemini key gets no profile. Quick look shows them the paper's own sentences that
probably say its aim and its future work.

## What we compared

- **Our own model**, the first one from `backend/training`. It learned from 25,000 sentences. A
  sentence counts when the model is at least 50% sure.
- **A search for typical wording**, such as "this study aimed to" or "future research".

Both skip the same junk, such as licences and addresses, and show at most 3 sentences for each part.

## The test

We took 50 open papers from 10 fields that neither had seen, and locked both methods and this rule
before we looked at them: the model wins only if its share of right sentences is at least as high, and
it finds at least one right sentence at least as often. We mixed the sentences up and judged each one
without its source.

| | Aim: right | Future work: right | Both: right | Found at least one, of 100 |
|---|---|---|---|---|
| Our model | 59 of 84 | 54 of 81 | 113 of 165 (68%) | 68 |
| Wording | 56 of 72 | 46 of 65 | 102 of 137 (74%) | 68 |

So Quick look searches for wording. It is also smaller: it adds no library and no model file.

## What we cannot say

- The difference is small. With 50 other papers the model could come out level or slightly ahead.
- Claude judged the sentences. Claude also wrote the wording and the rules that labelled the training
  data, and could sometimes guess the source from the words. An independent reader may judge otherwise.
- All papers were in English, with the full text. Quick look finds less in an abstract, and nothing in
  other languages.
- Of the 100 aims and future works we looked for, 32 had no right sentence. Some papers do not state them.

## When to look at this again

When we have a better model. Test it in the same way, on new papers.
