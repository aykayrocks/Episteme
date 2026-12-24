# 2. FastAPI, SQLite, and React with Vite

Date: 2026-12-24

| Part | Choice | Main alternative | Why |
|---|---|---|---|
| Backend | FastAPI | Django | The page is a separate React app, and there are no accounts, so most of what Django adds would go unused |
| Database | SQLite | PostgreSQL | One user, one computer. PostgreSQL would make every user install a database server |
| Frontend | React with Vite | Next.js | Next.js would add a second server. Its main benefit is for public websites |

## When to look at this again

Move to PostgreSQL if Episteme is ever hosted for many people. SQLite allows only one write at a
time. SQLAlchemy and Alembic support both, so that would be a change rather than a rewrite.
