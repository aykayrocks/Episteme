# 5. One search for many sources

Date: 2026-12-26

## The question

Should Episteme also search Crossref, arXiv, Europe PMC and Semantic Scholar, or is OpenAlex enough?

## What we measured

We ran 24 searches in different subjects on each website, took the first 20 papers of each, and looked
them up in OpenAlex by their DOI and by their title.

| Source | Papers that OpenAlex did not have | Can a web page ask it directly? |
| --- | --- | --- |
| Crossref | 2 of 480, a supplementary file and a video | Yes, 1 search a second |
| arXiv | 0 of 345 | No, since early 2026 |
| Europe PMC | 6 of 480, mostly conference summaries | Yes, 10 requests a second |
| Semantic Scholar | Not measured: it refused 34 of 34 tries without a key | Yes, but it needs a key to be reliable |

New papers were no different. OpenAlex had all 240 arXiv papers we checked that were 2 to 60 days old,
and all 200 Crossref articles that were 2 to 30 days old.

Abstracts were different. Of the 480 papers on OpenAlex's first pages, 123 had no abstract. Europe PMC
had 31 of those, and Crossref had 2.

## The decision

- OpenAlex stays the only place where we search. "Show papers from" uses its own record of where each
  paper is listed (`indexed_in`).
- Europe PMC fills in missing abstracts. A search never waits long for it, and works without it.

## What we give up

- Other websites put the papers in another order, so their first page can show papers that are further
  down in OpenAlex.
- When OpenAlex is down, there is no search.
- A search by meaning cannot use `indexed_in`, so there the choice applies only to the 50 closest papers.

Semantic Scholar had 30 of the 123 missing abstracts, 18 of them not in Europe PMC. It is worth another
look if students need more abstracts. Each student would need a key, and we would have to show its name
and logo.
