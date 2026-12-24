# Episteme

Episteme will help students and new researchers find, understand and compare academic papers. It
runs on your own computer.

**Status:** Paper discovery works: search any topic, paste a link or upload a PDF, then save
papers and group them into collections. The paper profile is next, and its first step works:
getting clean text out of a PDF.

## How it fits together

```
Browser page            Backend                 Database
React, port 5173  --->  FastAPI, port 8000 ---> SQLite, one file
```

1. You type a topic or paste a link, and the page asks the backend for `/api/search`.
2. If the database has the same search from the last day, the backend uses that answer.
3. Otherwise it asks [OpenAlex](https://openalex.org), a free index of papers, and stores the papers.
4. The backend replies in JSON, and the page shows the papers.

An uploaded PDF stays on your computer. The backend reads its first two pages, looks for the paper's
ID, and asks OpenAlex about that ID only.

## Run it on Windows

You need [Git](https://git-scm.com/), [Python](https://www.python.org/) 3.12,
[uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/) 24.15 or newer. Open PowerShell and check what you have:

```powershell
git --version
py -3.12 --version
uv --version
node --version
```

Install whichever is missing, then close PowerShell and open it again:

```powershell
winget install --id Git.Git -e
winget install --id Python.Python.3.12 -e
winget install --id astral-sh.uv -e
winget install --id OpenJS.NodeJS.LTS -e
```

Download the project. Avoid OneDrive folders, because syncing can lock files while tools use them.

```powershell
mkdir C:\dev
cd C:\dev
git clone https://github.com/aykayrocks/episteme.git
cd episteme
```

**Terminal 1: the backend.** The first run downloads the packages.

```powershell
cd C:\dev\episteme\backend
uv run python -m episteme
```

**Terminal 2: the page.** Leave the first terminal running and open a second one.

```powershell
cd C:\dev\episteme\frontend
npm.cmd install
npm.cmd run dev
```

Open <http://127.0.0.1:5173>. You should see a search box, and "Backend running. Database healthy" below it. Press `Ctrl+C` in
a terminal to stop that program.

You can search straight away. OpenAlex allows about 100 searches a day without a key and about
1,000 with a free one, and the page asks for a key when you need it. The key is kept in the Windows
Credential Manager, never in the project.

`npm.cmd` is the same tool as `npm`. Windows often blocks the plain `npm` command in PowerShell
because it is a script.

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

## Where things are

| Place | What it holds |
|---|---|
| `backend/src/episteme/__main__.py` | Starts the program |
| `backend/src/episteme/app.py` | Puts the parts of the backend together |
| `backend/src/episteme/health.py` | Answers `/api/health` |
| `backend/src/episteme/search.py` | Answers `/api/search` and stores the papers |
| `backend/src/episteme/uploads.py` | Keeps uploaded PDFs and finds which paper each one is |
| `backend/src/episteme/library.py` | Saves papers and groups them into collections |
| `backend/src/episteme/pdf.py` | Reads the raw text of a PDF |
| `backend/src/episteme/paper_text.py` | Turns raw text into clean paragraphs with page numbers |
| `backend/src/episteme/links.py` | Finds the paper's ID in a link |
| `backend/src/episteme/openalex.py` | Talks to OpenAlex |
| `backend/src/episteme/openalex_key.py`, `keys.py` | Save the OpenAlex key safely |
| `backend/src/episteme/database.py` | Opens the database and applies migrations |
| `backend/src/episteme/models.py` | Describes the tables |
| `backend/src/episteme/migrations/` | Numbered changes to the table structure |
| `backend/tests/` | Backend tests |
| `frontend/src/App.tsx` | The page |
| `frontend/src/SearchPage.tsx` | The search box and the results |
| `frontend/src/LibraryPage.tsx` | My papers: everything the user saved |
| `frontend/src/TextPage.tsx` | The text of a PDF, before and after cleaning |
| `frontend/src/library.ts`, `LibraryProvider.tsx` | Tell every part of the page what is saved |
| `frontend/src/PaperCard.tsx`, `PaperActions.tsx` | One paper, with its buttons |
| `frontend/src/UploadedPaper.tsx` | An uploaded PDF, and the form to correct its paper |
| `frontend/src/api.ts` | Sends the page's requests to the backend |
| `frontend/src/health.ts` | Asks the backend for its health |
| `docs/decisions/` | Why we chose what we chose |

Your data is kept outside the project, in `%LOCALAPPDATA%\Episteme`: the database is `episteme.db`,
and your PDFs are in the `pdfs` folder.
