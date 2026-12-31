# Episteme

Episteme helps students and new researchers in every field find academic papers, understand them,
compare them and spot possible research gaps. It is free and open source.

**[Try it in your browser](https://episteme-papers.vercel.app)**, or
**[install it on your own computer](docs/install.md)**.

![Three papers about air pollution side by side in a table, with what each one found and a link to its quotes](frontend/src/screenshots/table-light-wide.webp)

- **Find papers.** Search any topic, paste a link or add a PDF.
- **Understand a paper.** Get short answers about its question, methods, data, findings and limits. Each
  one has a quote that Episteme has looked up in the paper. You can ask your own questions too.
- **Compare up to 15 papers.** See them side by side in a table, and the methods, datasets, measures,
  regions and assumptions they share.
- **Spot possible gaps.** See what the authors call unknown, what none of the compared papers did, and how
  a whole topic changes over the years.
- **Keep your work.** Save papers in lists with notes, tags and reading progress. Export citations for
  Word, Zotero and LaTeX, or download your work as Word, PDF or Excel.

AI writes the answers, and it can be wrong, so check the quotes before you rely on one.

## On the website or on your own computer

| | Website | Your own computer |
|---|---|---|
| To start | Open the page. Searching needs no account | Follow the [install guide](docs/install.md), about 15 minutes |
| To save papers and use the AI | Sign in with Google | No account |
| AI | Two free tries in most countries, then your own free Gemini key | Your own free Gemini key |
| Your library | In the website's database, until you delete your account | Only on your computer |
| Your PDFs | Only their text is kept | Kept in a folder on your computer |

The AI is only for people who are 18 or older. The website's privacy page says what it keeps and who else
gets something.

## The pages

**Home** explains what Episteme does and has a search box. A search leads to the first of three steps:
**Question**, **Compare** and **Gaps**. **My papers** has what you keep, with your lists as tiles at
the top. All four are at the top of every page and in the sidebar. On a phone they are only in the sidebar.
The sidebar is closed until you press **Menu**. The sidebar also has **Settings**, where you change your keys and choose a light or dark look. A paper opens in a panel at
the side, so you keep your place in the list.

## How it fits together

```
Browser page            Backend                 Database
React, port 5173  --->  FastAPI, port 8000 ---> SQLite, one file
```

This is Episteme on your own computer. The website uses the same code, with three differences: it runs on
Vercel, it keeps its data in PostgreSQL, and your browser asks OpenAlex itself, so that each student uses
their own free searches. Decisions [7](docs/decisions/0007-a-library-for-each-person.md) to
[10](docs/decisions/0010-free-searches-and-free-tries.md) explain how it works.

1. You type a topic or paste a link, and the page asks the backend for `/api/search`.
2. If the database has the same search from the last day, the backend uses that answer.
3. Otherwise it asks [OpenAlex](https://openalex.org), a free index of papers, and stores the papers.
4. The backend replies in JSON, and the page shows the papers.

You can search in two ways. **Words** finds papers that use your words. **Meaning** finds papers about
the same thing, even if they use other words: "people who are bad at something think they are good at
it" finds "Unskilled and unaware of it". OpenAlex does both, so Episteme needs no model of its own for
this. [Decision 4](docs/decisions/0004-search-by-meaning.md) has the test behind that choice.

**Show papers from** limits a search to papers that are listed in arXiv, PubMed or Crossref. OpenAlex
collects from all of them and remembers where it found each paper, so this is still one search and no
paper shows up twice. While the OpenAlex box is ticked, every paper counts, so the other boxes change
nothing. `sources.ts` has this rule. [Decision 5](docs/decisions/0005-one-search-many-sources.md) has the test behind
that choice. When OpenAlex has no abstract, `europepmc.py` asks [Europe PMC](https://europepmc.org) for
it. If Europe PMC is slow or down, the search goes on without it.

Right above the papers you choose the order, the years, and whether to see only full free PDFs
(`SortBar.tsx`). OpenAlex's best match lifts papers with many citations, and those are often old, so
**Last 3 years** is one click away. Each choice is one search. The other filters stand on
the left. On a phone they are folded behind a **Filters** button, so that the papers are in sight.

Every paper has a label (`ReadLabel.tsx`). **Full paper, free** means that OpenAlex knows a free PDF,
which Episteme will try to download. **Free on another website** means that you can read it there, but
Episteme cannot get a PDF. The others are **Abstract only**, or only a title. On a paper that Episteme
cannot get in full, `FreeInstead.tsx` offers free ones from the same search, which costs nothing. A
button finds more, closest in meaning to the paper, and that takes one search.

On your own computer, an uploaded PDF stays there until you ask for a profile. The backend reads its first two
pages, looks for the paper's ID, and asks OpenAlex about that ID only. A copy of Episteme that runs as a
website keeps only the text of a PDF. [Decision 9](docs/decisions/0009-only-the-text-of-pdfs.md) says why.

You can also add a PDF on the page of a paper. Episteme then knows which paper it is, so it asks
nobody. It only checks that the title is at the start of the PDF, and warns you if it is not.

When you click **Free PDF**, the backend first checks that the website answers. If it is down, as even
large publishers are at times, Episteme opens another free copy, or tells you that there is none.

When you ask for a profile:

1. If you have not added a PDF, `full_text.py` downloads the free copy, if there is one. It tries
   PubMed Central and the websites that OpenAlex lists, and then OpenAlex's own copy. Some authors'
   own versions are in PubMed Central only as text, for text mining, and `manuscript.py` reads those.
   Episteme keeps a file only if it has the title of the paper. If no website helps, the AI reads the abstract, and
   the page says so.
2. The backend turns the PDF into clean sentences. Each one knows its page and its section.
3. `finder.py` chooses which sentences the AI reads. For nearly every paper that is all of them. A
   model of our own will replace this step.
4. [Gemini](https://ai.google.dev), Google's AI, writes a short answer and copies a quote for each
   part. If the paper does not say something, the page shows "Not stated".
5. `answers.py` looks up each quote. If it is not in the paper, the page does not show the answer.

When you compare papers:

1. Tick the box in front of any paper to put it on the comparison list. It works like a shopping
   basket: nothing on it goes into My papers unless you save it.
2. If the papers are from different fields, the page warns you. You can still go on.
3. Each paper needs a profile. Finished profiles are used again, so they cost nothing. The page says
   how many Gemini requests are left to make before it starts. It reads up to three papers at the
   same time, because most of the time goes into waiting for Gemini. The backend's log says how long
   each step took. If a Gemini model gives no answer in 75 seconds (`PATIENCE` in `gemini.py`),
   Episteme asks the next one too, and uses the first good answer. If you add a free
   [Groq](https://groq.com) key, Groq is the first to help, but only with short texts: its free plan
   takes 8,000 tokens a minute, and a whole paper is often longer.
4. In one request, Gemini reads the profiles and says which words mean the same thing, such as
   "ANOVA" and "analysis of variance".
5. `compare.py` looks up those words in each paper and does the counting. Click a bar in the chart to
   see the papers and quotes behind it.
6. `SideBySide.tsx` puts the profiles in a table: a column for each paper and a row for each part, with
   its quotes. It starts with what each paper found. It uses the profiles as they are now, so it costs
   no request. If you remove a paper from My papers, its profile goes too, and its column says so.
7. Below the table, `sayInWords.ts` turns the counts into plain sentences: what is the same, what is
   different and what is missing. A click shows the quotes. It calls something missing only if every
   paper is clear about it. The charts open with a button.

Every finished comparison is in the **History** on the Compare page. **Save this comparison** also keeps
it under a name of your own, in My papers under Saved comparisons.

A count is only about the papers you picked, never about a whole field.

**Gaps** starts from your newest comparison, and a menu lets you choose another. First come the next
steps and limits that the authors name themselves. Below them, `findGaps.ts` says what none of the
papers did, with quotes: countries and continents that are missing, and things that several papers have
but never together. It says a place is missing only if it knows the country of every paper. This uses no
request. A click looks for a gap in all of OpenAlex, and that takes one search. You can save a gap, and
find it again in My papers.

When you export citations, `citations.py` writes them from what OpenAlex says about each paper. The
AI has no part in it, because it could make up a page number.

**Download** gives you a paper's profile with your questions and notes, a comparison, your notes on the
papers in a list, a report about a whole field, or your saved gaps. You choose Word or PDF, and for a
comparison also Excel. The page itself makes the file from what you already have, with the quotes and a
link to each paper. This uses no Gemini request.

When you explore a topic under **Gaps**, **In the whole field** (the code calls this Trends):

1. OpenAlex counts all papers about the topic for each year and each country.
2. `trends.py` asks OpenAlex for up to 1,000 abstracts: the 200 best matches from each of five
   periods. The number is the same for each period, so an early share can be compared with a late one.
3. `trends_count.py` looks for methods, datasets, themes and countries in them. It takes the names
   from a list, from the keywords that OpenAlex gives to papers, and from the abstracts themselves. A
   paper counts only if its own title or abstract has the words, so every count has a sentence behind it.
4. `trends_ideas.py` suggests where a gap may be: questions that several authors call open, common
   methods and themes that hardly any paper joins although similar methods are used there, new methods,
   and continents that few papers name.
5. `trends_check.py` looks for each idea in all papers that OpenAlex has on the topic. If it does not
   hold there, or cannot be checked, the page does not show it.

This uses no Gemini requests. It takes about 10 to 30 OpenAlex requests, and the report is kept.

**What goes to Groq:** nothing, unless you add a Groq key. Then short texts, such as an abstract or the
profiles of a few papers, go there when Gemini is slow or refuses.

**What goes to Google:** the text of the paper, and the profiles when you compare, only after you press the button. On a free key,
Google may use that text to improve its products and people may read it, so do not send a paper that
is secret or not published yet. Google also says that you must be 18 or older, that the service is
not for consumer use, and that free use is not allowed for apps offered to people in the EEA,
Switzerland and the United Kingdom. The [install guide](docs/install.md#gemini-to-understand-and-compare-papers)
explains what that means for you.

## Install it

**[Follow the install guide](docs/install.md).** It covers Windows, Mac and Linux, and you don't need
to know how to code. It also explains the free keys, and how to update or remove Episteme.

## Run it as a developer

You need [Git](https://git-scm.com/) as well as the tools in the install guide. On Windows,
`winget install --id Git.Git -e` installs it. Avoid OneDrive folders, because syncing can lock files
while tools use them.

```powershell
mkdir C:\dev
cd C:\dev
git clone https://github.com/aykayrocks/episteme.git
```

Start the backend in one terminal:

```powershell
cd C:\dev\episteme\backend
uv run python -m episteme
```

Start the page in a second one, and open <http://127.0.0.1:5173>:

```powershell
cd C:\dev\episteme\frontend
npm.cmd install
npm.cmd run dev
```

`npm.cmd` is the same tool as `npm`. Windows often blocks the plain `npm` command in PowerShell
because it is a script. On a Mac or Linux, type `npm`.

## Known limitations

- **A daily limit on profiles and questions.** Episteme uses Gemini's free plan, so nobody has to
  pay. When the better models are used up for the day or slow, a simpler one takes over and makes more
  mistakes. When that one is used up too, you have to wait until the next day. Slow models use up
  more requests, because Episteme then asks the next one too.
- **A comparison can miss things.** It only knows what the profiles say, so a count can be too low.
  Papers without a PDF are read from their abstract, which leaves a lot out.
- **Some free papers have to be downloaded by hand.** Not every website lets programs download its
  free papers. A free OpenAlex key helps, because OpenAlex keeps copies of many of them. Each of
  those downloads takes about 1% of the key's free allowance for the day.
- **A PDF download cannot show every alphabet.** Chinese, Japanese, Arabic and Hebrew letters, for
  example, are missing. Episteme then tells you to choose Word.
- **Check your citations.** OpenAlex gives an author's name as one piece of text, so Episteme guesses
  which part is the family name. Some papers also have no volume or page numbers there.
- **A search by meaning finds at most 50 papers.** The field, the author, the source and the order
  apply only to those 50. "Only full free PDFs" leaves some out too. OpenAlex is sometimes too busy for this
  search. Searching by words usually still works then.
- **Some papers have no abstract.** Europe PMC fills in some of them, mostly in medicine and biology.
  The filter "Has an abstract" knows only the abstracts in OpenAlex, so it leaves those papers out.
- **Trends read only titles and abstracts, in English.** A paper that mentions a method may not use
  it, and a dataset that is only in the full text is missed. A suggested gap is a starting point:
  Episteme never claims that nobody has studied something.
- **Symbols.** Some publishers' PDFs store symbols as other letters, such as "μ" as "m". `symbols.py`
  knows the fonts that do this and repairs them. In a test on 630 papers, the share with a wrong symbol
  in their text went from 11% to under 3%. A symbol it cannot read shows as "�". Check important numbers in the PDF.
- **Tables and scans.** Most tables and formulas are left out, and a scan has no text to read.

## Run the checks

```powershell
cd C:\dev\episteme\backend
uv run ruff format .    # tidy the layout of the code
uv run ruff check .     # look for common mistakes
uv run python -m mypy             # check that data types fit together
uv run python -m pytest           # run the tests

cd C:\dev\episteme\frontend
npm.cmd run lint
npm.cmd run build
npm.cmd test
```

GitHub runs the same checks after every push.

Commands start with `python -m` because Windows Smart App Control blocks the small `.exe` files
that Python packages create. [Decision 3](docs/decisions/0003-tools-windows-allows.md) explains it.

## The demo website

The demo lets people look around without installing anything. It shows the app's own pages, so a
change to a page shows up in the demo too. `frontend/demo/backend.ts` answers the requests of the
pages from recorded samples. If you add a request to the app, add an answer there. Until then the
demo says that this part is missing.

```powershell
cd C:\dev\episteme\frontend
npm.cmd run build:demo
```

The result is in `frontend/demo/dist`. Nothing publishes it by itself. All sample papers have a CC BY
or CC0 licence, and `backend/demo/record.py` checks that.

## Where things are

| Place | What it holds |
|---|---|
| `backend/src/episteme/__main__.py` | Starts the program |
| `backend/src/episteme/app.py` | Puts the parts of the backend together |
| `backend/src/episteme/online.py`, `backend/website.py`, `vercel.json` | Start Episteme as a website |
| `backend/src/episteme/config.py` | Where the data is kept, and the settings of the website |
| `backend/src/episteme/people.py` | Makes sure that everyone sees only their own library |
| `backend/src/episteme/visits.py`, `accounts.py`, `google.py`, `lock.py` | On the website: who sends a request, signing in with Google, and locking keys |
| `backend/src/episteme/relay.py` | On the website: lets the student's browser ask OpenAlex |
| `backend/src/episteme/tries.py` | On the website: the two free AI tries |
| `backend/src/episteme/slow_replies.py` | Keeps slow answers for a while, in case the connection breaks |
| `backend/src/episteme/health.py` | Answers `/api/health` |
| `backend/src/episteme/search.py` | Answers `/api/search` and stores the papers |
| `backend/src/episteme/uploads.py` | Keeps uploaded PDFs, finds which paper each one is, and adds a PDF to a paper |
| `backend/src/episteme/files.py` | Keeps a PDF in a folder, or only its text on the website |
| `backend/src/episteme/upload_pieces.py` | Takes a large PDF in pieces, on the website |
| `backend/src/episteme/library.py` | Saves papers, with their lists, notes, tags and reading progress |
| `backend/src/episteme/citations.py` | Writes citations as APA, RIS or BibTeX |
| `backend/src/episteme/full_text.py` | Finds and downloads the free PDF of a paper, and finds a copy that opens in the browser |
| `backend/src/episteme/manuscript.py` | Reads a paper that PubMed Central has only as text |
| `backend/src/episteme/pdf.py` | Reads the raw text of a PDF |
| `backend/src/episteme/symbols.py` | Repairs symbols that a PDF stores as other letters |
| `backend/src/episteme/paper_text.py` | Turns raw text into clean paragraphs with page numbers |
| `backend/src/episteme/sections.py` | Recognises headings such as "Methods" |
| `backend/src/episteme/sentences.py` | Cuts the text into sentences |
| `backend/src/episteme/finder.py` | Chooses the sentences the AI reads. Our own model will go here |
| `backend/src/episteme/gemini.py` | Talks to Gemini, and asks the next model when one is slow |
| `backend/src/episteme/groq.py` | Talks to Groq, the optional helper for small jobs |
| `backend/src/episteme/answers.py` | Looks up every quote in the paper |
| `backend/src/episteme/profile.py` | Makes profiles and answers questions |
| `backend/src/episteme/compare.py` | Compares papers and counts what they share |
| `backend/src/episteme/compare_list.py` | The comparison list |
| `backend/src/episteme/gaps.py` | Keeps the gaps that the user saved |
| `backend/src/episteme/trends.py` | Makes a report about the trends in a topic |
| `backend/src/episteme/trends_count.py` | Counts methods, datasets, themes and countries in many abstracts |
| `backend/src/episteme/trends_ideas.py` | Suggests where a gap may be |
| `backend/src/episteme/trends_check.py` | Checks each idea against all of OpenAlex |
| `backend/src/episteme/trends_words.py` | The lists of names to look for |
| `backend/src/episteme/links.py` | Finds the paper's ID in a link |
| `backend/src/episteme/openalex.py` | Talks to OpenAlex |
| `backend/src/episteme/europepmc.py` | Finds abstracts that OpenAlex does not have |
| `backend/src/episteme/user_keys.py`, `keys.py` | Save the user's own keys safely |
| `backend/src/episteme/settings.py` | Remembers whether short texts may go to Groq |
| `backend/src/episteme/database.py` | Opens the database and applies migrations |
| `backend/src/episteme/models.py` | Describes the tables |
| `backend/src/episteme/migrations/` | Numbered changes to the table structure |
| `backend/training/` | Prepares the sentences that our own model will learn from. Not part of the program |
| `backend/tests/` | Backend tests |
| `frontend/src/App.tsx` | The three steps at the top, and which page is open |
| `frontend/src/Sidebar.tsx`, `Shelves.tsx` | Home, the steps, My papers with its lists, and Settings |
| `frontend/src/Logo.tsx` | The handwritten name |
| `frontend/src/Background.tsx` | The slow light behind every page |
| `frontend/src/SettingsPage.tsx`, `look.ts` | The user's keys, and the light or dark look |
| `frontend/src/SignInPage.tsx`, `AccountSettings.tsx`, `FreeTry.tsx` | On the website: signing in, the account, and the free AI tries |
| `frontend/src/PrivacyPage.tsx` | What Episteme keeps, and who else gets something |
| `frontend/src/askOpenAlex.ts` | On the website: asks OpenAlex from the browser |
| `frontend/src/SystemStatus.tsx` | Says at the foot of the page when the backend does not work, and links to the licences |
| `frontend/licences.ts`, `frontend/src/LicencesPage.tsx` | Collect the licences of the code and fonts by other people, and show them |
| `frontend/src/index.css` | How everything looks, in light and dark |
| `frontend/src/SearchPage.tsx` | The search on Home, and the Question page with the papers |
| `frontend/src/HomeStory.tsx`, `Screenshot.tsx` | What Episteme does, step by step, with pictures of its own pages |
| `frontend/src/PaperPick.tsx`, `PickedPapers.tsx` | The box to tick for a paper, and the bar that counts them |
| `frontend/src/PaperPanel.tsx` | The panel at the side that a paper opens in |
| `frontend/src/ExplainedText.tsx`, `words.ts` | Difficult words, with their meaning on a click |
| `frontend/src/SearchBy.tsx` | The choice between words and meaning, with its explanations |
| `frontend/src/SearchFilters.tsx` | The order and the filters of a search |
| `frontend/src/LibraryPage.tsx` | My papers: everything the user saved |
| `frontend/src/libraryChoices.ts`, `libraryViews.ts` | The lists and the search inside My papers, and what the user chose to see there |
| `frontend/src/PaperPage.tsx`, `AnswerText.tsx` | The profile, questions of one paper |
| `frontend/src/Notes.tsx`, `unsavedNotes.ts` | Your notes on one paper, also one that you have not added yet |
| `frontend/src/ComparePage.tsx` | The comparison list, and the button that starts a comparison |
| `frontend/src/CitedPapersPage.tsx` | Pick from the papers that a paper cites |
| `frontend/src/MorePapers.tsx`, `KeyForm.tsx` | Ask for the user's own free keys |
| `frontend/src/FieldWarning.tsx`, `fields.ts` | Warn when papers are from different fields |
| `frontend/src/ComparisonPage.tsx` | One comparison, and the charts of what the papers share |
| `frontend/src/SideBySide.tsx`, `useProfiles.ts` | The table with a column for each paper |
| `frontend/src/Overall.tsx`, `sayInWords.ts` | The plain sentences about all the papers |
| `frontend/src/findGaps.ts`, `countries.ts` | The rules for what counts as a possible gap |
| `frontend/src/GapsPage.tsx`, `Proof.tsx` | Possible gaps, each with its quotes |
| `frontend/src/SaveComparison.tsx`, `SavedComparisons.tsx` | Save a comparison under a name, and the saved ones in My papers |
| `frontend/src/SavedGaps.tsx` | The saved gaps in My papers |
| `frontend/src/TrendsPage.tsx`, `TrendReportPage.tsx` | Choose a topic, and the report about it |
| `frontend/src/TrendCharts.tsx`, `TrendEvidence.tsx` | The charts of a report, and the papers behind them |
| `frontend/src/trendWords.ts` | What a report says in words and numbers, for the page and for its download |
| `frontend/src/FreePdfPage.tsx` | Opens a free PDF, or explains that its website is down |
| `frontend/src/TextPage.tsx` | The text of a PDF, before and after cleaning. On the website, a quote opens here |
| `frontend/src/library.ts`, `LibraryProvider.tsx` | Tell every part of the page what is saved |
| `frontend/src/SaveButton.tsx`, `lastList.ts` | Save, which lets you pick one of your lists. The one used last comes first |
| `frontend/src/Popup.tsx`, `NewListForm.tsx` | The small box beside a button, and the form that makes a list |
| `frontend/src/Boards.tsx` | Your lists as tiles, at the top of My papers |
| `frontend/src/News.tsx`, `news.ts` | Says in the corner what has just happened, such as “Saved to “Thesis”.” |
| `frontend/src/Choices.tsx` | The boxes to tick for tags |
| `frontend/src/ReadingProgress.tsx` | To read, reading now or finished |
| `frontend/src/Citations.tsx` | Shows citations to copy or download |
| `frontend/src/DownloadButton.tsx` | The choice between Word, PDF and Excel |
| `frontend/src/download/` | Makes those files. `content.ts` describes what is in a file, `profileFile.ts`, `comparisonFile.ts`, `notesFile.ts`, `trendsFile.ts` and `gapsFile.ts` fill it, `drawing.ts` draws its chart, and `word.ts`, `pdf.ts` and `excel.ts` write it |
| `frontend/src/PaperCard.tsx`, `PaperActions.tsx` | One paper, with its buttons |
| `frontend/src/UploadedPaper.tsx` | An uploaded PDF, and the form to correct its paper |
| `frontend/src/useKeepFocus.ts` | Keeps a keyboard user's place while a button is off |
| `frontend/src/api.ts` | Sends the page's requests to the backend |
| `frontend/src/health.ts` | Asks the backend for its health |
| `frontend/demo/` | The demo website: the same pages, with recorded answers instead of a backend |
| `backend/demo/record.py` | Records those answers by running Episteme. Not part of the program |
| `LICENSE` | What others may do with the code |
| `docs/install.md` | The install guide for users |
| `docs/decisions/` | Why we chose what we chose |

On your own computer, your data is kept outside the project. On Windows it is in `%LOCALAPPDATA%\Episteme`: the database is `episteme.db`,
and your PDFs are in the `pdfs` folder.

## Licence

The code of Episteme is under the [MIT licence](LICENSE). Anyone may use, change and share it, as long
as they keep the copyright notice.

The licence does not cover what other people made. The sample papers in the demo and the pictures of
them keep their own licences (CC BY or CC0), and the demo names their authors. The packages, fonts and
training data that Episteme uses keep their own licences too.
