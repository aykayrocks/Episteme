# Episteme

Episteme will help students and new researchers find, understand and compare academic papers. It
runs on your own computer.

**Status:** Phase 1. The page, the backend and the database can talk to each other. There are no
research features yet.

## How it fits together

```
Browser page            Backend                 Database
React, port 5173  --->  FastAPI, port 8000 ---> SQLite, one file
```

1. The page asks the backend for `/api/health`.
2. The backend reads the database.
3. The backend replies in JSON, and the page shows the result.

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

Open <http://127.0.0.1:5173>. You should see "Backend running. Database healthy". Press `Ctrl+C` in
a terminal to stop that program.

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
| `backend/src/episteme/database.py` | Opens the database and applies migrations |
| `backend/src/episteme/models.py` | Describes the tables |
| `backend/src/episteme/migrations/` | Numbered changes to the table structure |
| `backend/tests/` | Backend tests |
| `frontend/src/App.tsx` | The page |
| `frontend/src/health.ts` | Asks the backend for its health |
| `docs/decisions/` | Why we chose what we chose |

Your data is kept outside the project, in `%LOCALAPPDATA%\Episteme\episteme.db`.
