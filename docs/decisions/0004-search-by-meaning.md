# 4. Let OpenAlex search by meaning

Date: 2026-12-26

A search by words misses papers that say the same thing in other words. Students who are new to a
topic often don't know its words yet.

## How it works

A model turns a text into a list of numbers, called an **embedding**. Texts with a similar meaning get
similar numbers. OpenAlex has done this for its papers. When we send `search.semantic` with a text, it
does the same with that text and returns the papers with the nearest numbers.

## The test

We wrote 40 descriptions of well-known papers in everyday words, such as "how much plastic rubbish
ends up in the sea", from many fields. For each one we checked how high the paper was in the results.
The share of papers found in the first 20 results is called **recall at 20**.

| Search | In the first 5 | In the first 20 | In the first 200 |
|---|---|---|---|
| By words | 0 of 40 | 1 of 40 | 6 of 40 |
| By meaning | 13 of 40 | 14 of 40 | 15 of 40, but it gives only 50 |
| Both lists mixed | 8 of 40 | 14 of 40 | 17 of 40 |

This is a small, hard test: only one paper counts as right, and other good papers count as wrong. We
also wrote the descriptions ourselves. It shows which search is better at this, not how good either
one is in general.

## What we compared

| Option | Cost for the user | Why, or why not |
|---|---|---|
| **OpenAlex's own search by meaning** | The same as a normal search: $0.001 of a free allowance of $0.10 a day without a key, or $1 with a free key | Looks through OpenAlex's papers. Nothing to install or store |
| Search by words, then let our own small model reorder the results | Free, but a large download | It can only reorder what the words found. In the test, 34 of 40 papers were not even in the first 200 |
| Search by words, then reorder with Gemini's embeddings | Needs a Gemini key | The same problem. Google does not publish the free limit |
| Our own index of all papers | Far too big for a laptop or free hosting | OpenAlex already has one |

On a website it would work in the same way. The work happens at OpenAlex, so it adds no model to the
download, no vectors to the database and almost no processor time.

## What we give up

- At most 50 papers for each search. That is why the search by words stays, and stays the default.
- OpenAlex cannot filter this search by field or author, or sort it. `search.py` does that with the 50
  papers.
- OpenAlex allows one search by meaning a second, for each key or, without a key, each internet
  address. On a website where everyone shares one key, that limit is for all of them together.
- It is sometimes too busy. Episteme tries twice, and then offers the search by words.
- We cannot improve OpenAlex's model. A model of our own fits better in `finder.py`.

## When to look at this again

- If OpenAlex changes the price or the limits.
- If we want to search inside the user's own PDFs, which OpenAlex does not have.
